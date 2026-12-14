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
        'version' => '2.2.6',
        'release_date' => '2026-12-14',
        'min_electron_major' => 28,
        'min_patch_client_version' => '2.2.5',
        'notes' => [
            'Abertura Garantida Pos-Instalacao: compatibilidade completa de sandbox (--no-sandbox e sandbox: false em todas as janelas) com elevacao de administrador, recuperacao segura de instancia travada e diagnostico de boot/GPU.',
            'Instalador WPF Aprimorado: atalhos e inicializacao imediata ao concluir marcados por padrao, com aviso detalhado caso o executavel falhe ao abrir.',
            'Widget Desktop Sob Permissao: desativado por padrao em instalacoes limpas, sem ativacao forcada no assistente de impressoras e sem abertura automatica por alertas quando desligado.',
        ],
        'patch' => [
            'available' => true,
            'filename' => 'ThunderTools-patch-2.2.6.asar.gz',
            'url' => 'https://thundertools.app.br/releases/ThunderTools-patch-2.2.6.asar.gz',
            'size_bytes' => 1415196,
            'sha256_gz' => '24250d126372cc66bdb822da595d4c751ed02a58ecabf23c3ddd63c93eac649d',
            'sha256_asar' => '5f0bafe0968bac941bd60438787e938ed5f444311c4504f92a657d5e1c365d1f',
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
