<?php
/**
 * Modelo de configuração do portal ThunderTools (thundertools.app.br).
 * Copie este arquivo para config.php no servidor e preencha as credenciais reais.
 * IMPORTANTE: nunca versione config.php no GitHub!
 */
if (realpath(__FILE__) === realpath($_SERVER['SCRIPT_FILENAME'] ?? '')) {
    http_response_code(403);
    exit('Forbidden');
}

return [
    'site_url' => 'https://thundertools.app.br',
    'ip_salt' => 'troque-por-um-segredo-aleatorio',
    'db' => [
        'mysql' => [
            'host' => '127.0.0.1',
            'port' => 3306,
            'name' => 'thundertools_db',
            'user' => 'thundertools',
            'pass' => 'SUA_SENHA_AQUI',
        ],
        'pgsql' => [
            'host' => '127.0.0.1',
            'port' => 5432,
            'name' => 'thundertools_db',
            'user' => 'thundertools',
            'pass' => 'SUA_SENHA_AQUI',
        ],
    ],
    'release' => [
        'version' => '2.1.2',
        'release_date' => '2026-12-02',
        'min_electron_major' => 28,
        'min_patch_client_version' => '2.1.2',
        'notes' => [
            'Correção definitiva do erro "Invalid package" na auto-atualização por patch (uso de original-fs + staging seguro + troca atômica no mesmo volume)',
            'Thunder IA blindada para responder exclusivamente sobre o sistema Windows, hardware e manutenções',
            'Card único e limpo de recusa quando a pergunta estiver fora do escopo de manutenção',
        ],
        'patch' => [
            'available' => true,
            'filename' => 'ThunderTools-patch-2.1.2.asar.gz',
            'url' => 'https://github.com/Kaiqxxe/ThunderTools/releases/download/Execut%C3%A1vel/ThunderTools-patch-2.1.2.asar.gz',
            'size_bytes' => 1209857,
            'sha256_gz' => '767ed0d35344f104abfa23c44784959a1d1bcb119b752c6dfe48da32d68e90c2',
            'sha256_asar' => 'a03b2707f971b99d84606e3ba536547938e5e8995b8475965ac030978b13ce63',
        ],
        'github_repo' => 'https://github.com/Kaiqxxe/ThunderTools',
        'artifacts' => [
            'setup' => [
                'label' => 'Instalador Oficial (Personalizado)',
                'filename' => 'ThunderTools.Setup.2.1.2.exe',
                'size_bytes' => 113669120,
                'size_label' => '108,4 MB',
                'sha256' => '720ba9fa5698fe17ae8e7c9e38f26fc7f14ee816454d2ab52f36f5b3cff83e63',
                'url' => 'https://github.com/Kaiqxxe/ThunderTools/releases/download/Execut%C3%A1vel/ThunderTools.Setup.2.1.2.exe',
            ],
            'portable' => [
                'label' => 'Versão Portátil (Sem Instalação)',
                'filename' => 'ThunderTools.2.1.2.exe',
                'size_bytes' => 74775665,
                'size_label' => '71,3 MB',
                'sha256' => 'f3b8f0c250186a8a1c9c5a21c25b18c434e54898a4fb07c4c577185429d5dc3d',
                'url' => 'https://github.com/Kaiqxxe/ThunderTools/releases/download/Execut%C3%A1vel/ThunderTools.2.1.2.exe',
            ],
        ],
    ],
];
