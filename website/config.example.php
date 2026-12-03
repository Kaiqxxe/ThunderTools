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
        'version' => '2.1.3',
        'release_date' => '2026-12-03',
        'min_electron_major' => 28,
        'min_patch_client_version' => '2.1.2',
        'notes' => [
            'Nova função "Começar a registrar" no topo e no painel inicial: grava automaticamente todos os testes, diagnósticos e análises da Thunder IA com evidências reais para o laudo',
            'Painel de gerenciamento da sessão de testes com cronômetro, exclusão individual e registro de verificações físicas manuais de bancada',
            'Integração direta nos 3 formatos de laudo (Ordem de Serviço, Laudo Simplificado e Dossiê Técnico) exibindo os testes reais da sessão sem preenchimento genérico',
            'Nova logo oficial do ThunderTools no cabeçalho do aplicativo e ajuste de alinhamento nos modais de detalhes',
        ],
        'patch' => [
            'available' => true,
            'filename' => 'ThunderTools-patch-2.1.3.asar.gz',
            'url' => 'https://github.com/Kaiqxxe/ThunderTools/releases/download/Execut%C3%A1vel/ThunderTools-patch-2.1.3.asar.gz',
            'size_bytes' => 1226602,
            'sha256_gz' => 'eeb4d235289748f486c29132d16bf6f95602f24191b272ce3fe2f124d67a6b37',
            'sha256_asar' => '2729ec34942fc98d51fdf370169e6518f1d16ad4029938f5af77498d55062f92',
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
