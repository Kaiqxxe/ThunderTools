<?php
declare(strict_types=1);

if (realpath(__FILE__) === realpath($_SERVER['SCRIPT_FILENAME'] ?? '')) {
    http_response_code(403);
    exit('Forbidden');
}

function tt_load_config(): array
{
    static $cfg = null;
    if ($cfg !== null) {
        return $cfg;
    }
    $localPath = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'config.php';
    $examplePath = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'config.example.php';
    if (is_file($localPath)) {
        $cfg = require $localPath;
    } elseif (is_file($examplePath)) {
        $cfg = require $examplePath;
    } else {
        $cfg = [];
    }
    return is_array($cfg) ? $cfg : [];
}

/**
 * Conecta no thundertools_db via PDO (tenta MariaDB/MySQL e faz fallback automático para PostgreSQL 16).
 * Retorna ['pdo' => PDO, 'driver' => 'mysql'|'pgsql'] ou null se indisponível.
 */
function tt_connect_db(array $cfg): ?array
{
    static $cached = false;
    if ($cached !== false) {
        return $cached;
    }

    $dbCfg = $cfg['db'] ?? [];
    $pdoOptions = [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_TIMEOUT => 3,
    ];

    // 1) MariaDB / MySQL
    if (extension_loaded('pdo_mysql') && !empty($dbCfg['mysql'])) {
        $m = $dbCfg['mysql'];
        try {
            $dsn = sprintf(
                'mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
                $m['host'] ?? '127.0.0.1',
                (int)($m['port'] ?? 3306),
                $m['name'] ?? 'thundertools_db'
            );
            $pdo = new PDO($dsn, (string)($m['user'] ?? ''), (string)($m['pass'] ?? ''), $pdoOptions);
            $cached = ['pdo' => $pdo, 'driver' => 'mysql'];
            return $cached;
        } catch (Throwable $e) {
            // Fallback para PostgreSQL abaixo
        }
    }

    // 2) PostgreSQL 16
    if (extension_loaded('pdo_pgsql') && !empty($dbCfg['pgsql'])) {
        $p = $dbCfg['pgsql'];
        try {
            $dsn = sprintf(
                'pgsql:host=%s;port=%d;dbname=%s',
                $p['host'] ?? '127.0.0.1',
                (int)($p['port'] ?? 5432),
                $p['name'] ?? 'thundertools_db'
            );
            $pdo = new PDO($dsn, (string)($p['user'] ?? ''), (string)($p['pass'] ?? ''), $pdoOptions);
            $cached = ['pdo' => $pdo, 'driver' => 'pgsql'];
            return $cached;
        } catch (Throwable $e) {
            // Fallback para armazenamento em arquivo JSON
        }
    }

    $cached = null;
    return null;
}

function tt_ensure_schema(PDO $pdo, string $driver): void
{
    $pdo->exec(
        'CREATE TABLE IF NOT EXISTS tt_download_counters (
            artifact_key VARCHAR(64) PRIMARY KEY,
            total_downloads BIGINT NOT NULL DEFAULT 0,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )'
    );

    if ($driver === 'pgsql') {
        $pdo->exec(
            'CREATE TABLE IF NOT EXISTS tt_download_logs (
                id BIGSERIAL PRIMARY KEY,
                artifact_key VARCHAR(64) NOT NULL,
                version VARCHAR(32) NOT NULL,
                ip_hash CHAR(64) NULL,
                user_agent VARCHAR(255) NULL,
                referer VARCHAR(255) NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )'
        );
    } else {
        $pdo->exec(
            'CREATE TABLE IF NOT EXISTS tt_download_logs (
                id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                artifact_key VARCHAR(64) NOT NULL,
                version VARCHAR(32) NOT NULL,
                ip_hash CHAR(64) NULL,
                user_agent VARCHAR(255) NULL,
                referer VARCHAR(255) NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_artifact_created (artifact_key, created_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
        );
    }
}

function tt_is_missing_table_error(Throwable $e): bool
{
    if (!($e instanceof PDOException)) {
        return false;
    }
    $code = (string)$e->getCode();
    return $code === '42S02' || $code === '42P01';
}

function tt_run_with_schema_retry(PDO $pdo, string $driver, callable $fn)
{
    try {
        return $fn($pdo);
    } catch (Throwable $e) {
        if (!tt_is_missing_table_error($e)) {
            throw $e;
        }
        tt_ensure_schema($pdo, $driver);
        return $fn($pdo);
    }
}

function tt_fallback_file_path(): string
{
    $dir = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'storage';
    if (!is_dir($dir)) {
        @mkdir($dir, 0750, true);
    }
    return $dir . DIRECTORY_SEPARATOR . 'download_counts.json';
}

function tt_get_download_counts(array $cfg): array
{
    $counts = ['setup' => 0, 'portable' => 0];
    $conn = tt_connect_db($cfg);

    if ($conn !== null) {
        try {
            $rows = tt_run_with_schema_retry($conn['pdo'], $conn['driver'], static function (PDO $pdo): array {
                $stmt = $pdo->query('SELECT artifact_key, total_downloads FROM tt_download_counters');
                return $stmt->fetchAll();
            });
            foreach ($rows as $row) {
                $k = (string)$row['artifact_key'];
                $counts[$k] = (int)$row['total_downloads'];
            }
            return ['engine' => $conn['driver'], 'counts' => $counts];
        } catch (Throwable $e) {
            // Segue para fallback em arquivo
        }
    }

    $file = tt_fallback_file_path();
    if (is_file($file)) {
        $raw = @file_get_contents($file);
        $decoded = is_string($raw) ? json_decode($raw, true) : null;
        if (is_array($decoded)) {
            foreach ($decoded as $k => $v) {
                $counts[(string)$k] = (int)$v;
            }
        }
    }

    return ['engine' => 'file', 'counts' => $counts];
}

function tt_record_download(array $cfg, string $artifactKey, string $version): void
{
    $ip = $_SERVER['HTTP_CF_CONNECTING_IP']
        ?? $_SERVER['HTTP_X_FORWARDED_FOR']
        ?? $_SERVER['REMOTE_ADDR']
        ?? '';
    if (str_contains($ip, ',')) {
        $ip = trim(explode(',', $ip)[0]);
    }
    $salt = (string)($cfg['ip_salt'] ?? 'thundertools-salt');
    $ipHash = $ip !== '' ? hash('sha256', $ip . '|' . $salt) : null;
    $ua = substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255);
    $ref = substr((string)($_SERVER['HTTP_REFERER'] ?? ''), 0, 255);

    $conn = tt_connect_db($cfg);
    if ($conn !== null) {
        try {
            $pdo = $conn['pdo'];
            if ($conn['driver'] === 'pgsql') {
                $sql = 'INSERT INTO tt_download_counters (artifact_key, total_downloads, updated_at)
                        VALUES (:k, 1, CURRENT_TIMESTAMP)
                        ON CONFLICT (artifact_key)
                        DO UPDATE SET total_downloads = tt_download_counters.total_downloads + 1, updated_at = CURRENT_TIMESTAMP';
            } else {
                $sql = 'INSERT INTO tt_download_counters (artifact_key, total_downloads, updated_at)
                        VALUES (:k, 1, CURRENT_TIMESTAMP)
                        ON DUPLICATE KEY UPDATE total_downloads = total_downloads + 1, updated_at = CURRENT_TIMESTAMP';
            }
            tt_run_with_schema_retry($pdo, $conn['driver'], static function (PDO $db) use ($sql, $artifactKey): void {
                $stmt = $db->prepare($sql);
                $stmt->execute([':k' => $artifactKey]);
            });

            tt_run_with_schema_retry($pdo, $conn['driver'], static function (PDO $db) use ($artifactKey, $version, $ipHash, $ua, $ref): void {
                $logStmt = $db->prepare(
                    'INSERT INTO tt_download_logs (artifact_key, version, ip_hash, user_agent, referer)
                     VALUES (:k, :v, :ip, :ua, :ref)'
                );
                $logStmt->execute([
                    ':k' => $artifactKey,
                    ':v' => $version,
                    ':ip' => $ipHash,
                    ':ua' => $ua,
                    ':ref' => $ref,
                ]);
            });
            return;
        } catch (Throwable $e) {
            // Continua para fallback em arquivo
        }
    }

    $file = tt_fallback_file_path();
    $fp = @fopen($file, 'c+');
    if ($fp !== false) {
        if (@flock($fp, LOCK_EX)) {
            $raw = stream_get_contents($fp);
            $data = is_string($raw) && $raw !== '' ? json_decode($raw, true) : [];
            if (!is_array($data)) {
                $data = [];
            }
            $data[$artifactKey] = ((int)($data[$artifactKey] ?? 0)) + 1;
            rewind($fp);
            ftruncate($fp, 0);
            fwrite($fp, json_encode($data, JSON_PRETTY_PRINT));
            fflush($fp);
            flock($fp, LOCK_UN);
        }
        fclose($fp);
    }
}
