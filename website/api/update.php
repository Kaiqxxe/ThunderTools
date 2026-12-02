<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('X-Content-Type-Options: nosniff');

require_once __DIR__ . '/db.php';

$cfg = tt_load_config();
$siteUrl = rtrim((string)($cfg['site_url'] ?? 'https://thundertools.app.br'), '/');
$release = $cfg['release'] ?? [];
$patchCfg = $release['patch'] ?? [];

$version = (string)($release['version'] ?? '2.1.0');
$releaseDate = (string)($release['release_date'] ?? '');
$minElectronMajor = (int)($release['min_electron_major'] ?? $patchCfg['min_electron_major'] ?? 28);
$minPatchClientVersion = trim((string)($release['min_patch_client_version'] ?? $patchCfg['min_client_version'] ?? '2.1.2'));
$clientVersionRaw = trim((string)($_GET['v'] ?? ''));
$clientVersion = ltrim($clientVersionRaw, 'vV');
$notes = is_array($release['notes'] ?? null) ? array_values($release['notes']) : [];

$clientSupportsPatch = true;
if ($clientVersion !== '' && $minPatchClientVersion !== '' && preg_match('/^\d+\.\d+\.\d+/', $clientVersion)) {
    $clientSupportsPatch = version_compare($clientVersion, $minPatchClientVersion, '>=');
}

$patchUrl = trim((string)($patchCfg['url'] ?? ''));
$shaGz = strtolower(trim((string)($patchCfg['sha256_gz'] ?? '')));
$shaAsar = strtolower(trim((string)($patchCfg['sha256_asar'] ?? '')));
$patchAvailable = $clientSupportsPatch
    && !empty($patchCfg['available'])
    && $patchUrl !== ''
    && preg_match('/^[a-f0-9]{64}$/', $shaGz) === 1
    && preg_match('/^[a-f0-9]{64}$/', $shaAsar) === 1;

echo json_encode([
    'ok' => true,
    'version' => $version,
    'releaseDate' => $releaseDate,
    'minElectronMajor' => $minElectronMajor,
    'notes' => $notes,
    'patch' => [
        'available' => $patchAvailable,
        'filename' => (string)($patchCfg['filename'] ?? ''),
        'url' => $patchUrl,
        'sizeBytes' => (int)($patchCfg['size_bytes'] ?? 0),
        'sha256Gz' => $shaGz,
        'sha256Asar' => $shaAsar,
    ],
    'fullSetupUrl' => $siteUrl . '/download.php?type=setup',
    'portableUrl' => $siteUrl . '/download.php?type=portable',
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
