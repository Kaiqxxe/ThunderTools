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
        'version' => '2.1.0',
        'release_date' => '2026-12-02',
        'min_electron_major' => 28,
        'notes' => [
            'Auto-atualização incremental por patch (~1,15 MB) sem reinstalar, com dupla verificação SHA-256 e rollback automático',
            'Novo design editorial corporativo em todos os relatórios PDF e HTML (Ordem de Serviço, Laudo Simplificado e Dossiê Técnico)',
            'Botão de atualização discreto na barra superior com detecção automática de versão instalada e portátil',
        ],
        'patch' => [
            'available' => true,
            'filename' => 'ThunderTools-patch-2.1.0.asar.gz',
            'url' => 'https://github.com/Kaiqxxe/ThunderTools/releases/download/Execut%C3%A1vel/ThunderTools-patch-2.1.0.asar.gz',
            'size_bytes' => 1206170,
            'sha256_gz' => '5017cf26b1ea66f80994a22e0f11dd3f5e975336c4f218721d4f540e8e1a55ad',
            'sha256_asar' => 'fea1b650843ad4461ea03e6bbad4c6a695acdcd90baa4d2fbe2e334e0566ab66',
        ],
        'github_repo' => 'https://github.com/Kaiqxxe/ThunderTools',
        'artifacts' => [
            'setup' => [
                'label' => 'Instalador Oficial (Personalizado)',
                'filename' => 'ThunderTools.Setup.2.1.0.exe',
                'size_bytes' => 113667072,
                'size_label' => '108,4 MB',
                'sha256' => 'a008ea1b5e29dbd1e36876505f5b443b200d71680cec86025b9c5c19a955823d',
                'url' => 'https://github.com/Kaiqxxe/ThunderTools/releases/download/Execut%C3%A1vel/ThunderTools.Setup.2.1.0.exe',
            ],
            'portable' => [
                'label' => 'Versão Portátil (Sem Instalação)',
                'filename' => 'ThunderTools.2.1.0.exe',
                'size_bytes' => 74772914,
                'size_label' => '71,3 MB',
                'sha256' => '61e230b15b3b1eda50430ac241a69087419838ec04bbc9e360bfb919d7f22a65',
                'url' => 'https://github.com/Kaiqxxe/ThunderTools/releases/download/Execut%C3%A1vel/ThunderTools.2.1.0.exe',
            ],
        ],
    ],
];
