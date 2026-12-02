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
        'version' => '2.0.5',
        'release_date' => '2026-12-02',
        'github_repo' => 'https://github.com/Kaiqxxe/ThunderTools',
        'artifacts' => [
            'setup' => [
                'label' => 'Instalador Oficial (Personalizado)',
                'filename' => 'ThunderTools.Setup.2.0.5.exe',
                'size_bytes' => 113657856,
                'size_label' => '108,4 MB',
                'sha256' => '3c567e25b43b5da514936b8fef4a96e18ec6825db5e6bdcaaf0375de43c66887',
                'url' => 'https://github.com/Kaiqxxe/ThunderTools/releases/download/Execut%C3%A1vel/ThunderTools.Setup.2.0.5.exe',
            ],
            'portable' => [
                'label' => 'Versão Portátil (Sem Instalação)',
                'filename' => 'ThunderTools.2.0.5.exe',
                'size_bytes' => 74766182,
                'size_label' => '71,3 MB',
                'sha256' => 'cf6ab066b3dc661234321c7a6b2c272182afc9055b5a08d72377711a5040bef8',
                'url' => 'https://github.com/Kaiqxxe/ThunderTools/releases/download/Execut%C3%A1vel/ThunderTools.2.0.5.exe',
            ],
        ],
    ],
];
