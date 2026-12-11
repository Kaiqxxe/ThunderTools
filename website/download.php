<?php
declare(strict_types=1);

header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('X-Robots-Tag: noindex, nofollow');

require_once __DIR__ . '/api/db.php';

$cfg = tt_load_config();
$release = $cfg['release'] ?? [];
$artifacts = $release['artifacts'] ?? [];

$type = strtolower(trim((string)($_GET['type'] ?? 'setup')));
if (!isset($artifacts[$type]) || empty($artifacts[$type]['url'])) {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    exit('Opcao de download invalida.');
}

$targetUrl = (string)$artifacts[$type]['url'];
$version = (string)($release['version'] ?? '2.1.0');

// Valida que o redirecionamento é estritamente para o domínio esperado (previne open redirect)
$parsedHost = parse_url($targetUrl, PHP_URL_HOST);
if (!in_array($parsedHost, ['github.com', 'objects.githubusercontent.com', 'thundertools.app.br', 'www.thundertools.app.br'], true)) {
    http_response_code(500);
    header('Content-Type: text/plain; charset=utf-8');
    exit('Destino de download nao autorizado.');
}

tt_record_download($cfg, $type, $version);

header('Location: ' . $targetUrl, true, 302);
exit;
