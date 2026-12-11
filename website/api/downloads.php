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

$patchCfg = $release['patch'] ?? [];
$patchSizeBytes = (int)($patchCfg['size_bytes'] ?? 0);
$patchSizeLabel = $patchSizeBytes > 0
    ? ($patchSizeBytes < 1048576
        ? round($patchSizeBytes / 1024) . ' KB'
        : str_replace('.', ',', number_format($patchSizeBytes / 1048576, 2, '.', '')) . ' MB')
    : '';

echo json_encode([
    'ok' => true,
    'engine' => $stats['engine'],
    'version' => (string)($release['version'] ?? '2.1.0'),
    'releaseDate' => (string)($release['release_date'] ?? ''),
    'notes' => is_array($release['notes'] ?? null) ? array_values($release['notes']) : [],
    'patch' => [
        'available' => !empty($patchCfg['available']) && !empty($patchCfg['url']),
        'filename' => (string)($patchCfg['filename'] ?? ''),
        'sizeBytes' => $patchSizeBytes,
        'sizeLabel' => $patchSizeLabel,
        'sha256Gz' => strtolower(trim((string)($patchCfg['sha256_gz'] ?? ''))),
        'sha256Asar' => strtolower(trim((string)($patchCfg['sha256_asar'] ?? ''))),
        'url' => (string)($patchCfg['url'] ?? ''),
    ],
    'total' => $total,
    'artifacts' => $artifactsOut,
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
