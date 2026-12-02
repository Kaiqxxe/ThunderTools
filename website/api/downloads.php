<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('X-Content-Type-Options: nosniff');

require_once __DIR__ . '/db.php';

$cfg = tt_load_config();
$release = $cfg['release'] ?? [];
$artifactsCfg = $release['artifacts'] ?? [];
$stats = tt_get_download_counts($cfg);
$counts = $stats['counts'];

$artifactsOut = [];
$total = 0;

foreach ($artifactsCfg as $key => $meta) {
    $count = (int)($counts[$key] ?? 0);
    $total += $count;
    $artifactsOut[$key] = [
        'key' => $key,
        'label' => (string)($meta['label'] ?? $key),
        'filename' => (string)($meta['filename'] ?? ''),
        'sizeBytes' => (int)($meta['size_bytes'] ?? 0),
        'sizeLabel' => (string)($meta['size_label'] ?? ''),
        'sha256' => (string)($meta['sha256'] ?? ''),
        'count' => $count,
        'downloadUrl' => 'download.php?type=' . rawurlencode((string)$key),
        'directUrl' => (string)($meta['url'] ?? ''),
    ];
}

echo json_encode([
    'ok' => true,
    'engine' => $stats['engine'],
    'version' => (string)($release['version'] ?? '2.0.5'),
    'releaseDate' => (string)($release['release_date'] ?? ''),
    'total' => $total,
    'artifacts' => $artifactsOut,
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
