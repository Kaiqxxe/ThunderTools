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
        'version' => '2.2.7',
        'release_date' => '2026-12-14',
        'min_electron_major' => 28,
        'min_patch_client_version' => '2.2.5',
        'notes' => [
            'Correção do Widget Desktop ao Minimizar: mantido sempre visível em nível flutuante quando autorizado pelo usuário, evitando que desapareça atrás de outras janelas ou ao minimizar para a bandeja.',
            'Posicionamento Inicial Aprimorado: ajuste da coordenada padrão do Widget para não cobrir os botões de minimizar e fechar da janela principal.',
        ],
        'patch' => [
            'available' => true,
            'filename' => 'ThunderTools-patch-2.2.7.asar.gz',
            'url' => 'https://thundertools.app.br/releases/ThunderTools-patch-2.2.7.asar.gz',
            'size_bytes' => 1416141,
            'sha256_gz' => 'e2c88d49b0de39b5215ad03545ed85980bfa4ef4a91eb35b62f1b1b53ca6a616',
            'sha256_asar' => '0ccb7ad19d2f7204c91952f84070c2a4c47e22ff815665742785d83ddfd5238c',
        ],
        'github_repo' => 'https://github.com/Kaiqxxe/ThunderTools',
        'artifacts' => [
            'setup' => [
                'label' => 'Instalador Oficial (Personalizado)',
                'filename' => 'ThunderTools.Setup.2.2.6.exe',
                'size_bytes' => 113872896,
                'size_label' => '108,6 MB',
                'sha256' => '6c03cbfab3dff92c8c9eec67ff9903217529b6cef240f98a9ff6b699939845d8',
                'url' => 'https://thundertools.app.br/releases/ThunderTools.Setup.2.2.6.exe',
            ],
            'portable' => [
                'label' => 'Versão Portátil (Sem Instalação)',
                'filename' => 'ThunderTools.2.2.6.exe',
                'size_bytes' => 74917580,
                'size_label' => '71,4 MB',
                'sha256' => '4579c57394f5829cb7140b44bbc57756933b71034289d96111a4fc32ded234c7',
                'url' => 'https://thundertools.app.br/releases/ThunderTools.2.2.6.exe',
            ],
        ],
    ],
];
