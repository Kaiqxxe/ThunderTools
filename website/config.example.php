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
        'version' => '2.2.8',
        'release_date' => '2026-12-14',
        'min_electron_major' => 28,
        'min_patch_client_version' => '2.2.5',
        'notes' => [
            'Auto-updater definitivo: correção da troca atômica do app.asar em apps instalados e fallback cmd, evitando retorno à versão antiga ao reabrir.',
            'Redesign visual completo (Fases 1-3): paleta unificada, barra lateral agrupada e os 6 cards principais enquadrados acima da dobra sem rolagem.',
            'Produtividade nas ferramentas: filtros locais instantâneos com destaque de busca e histórico acionável com botão Repetir.',
            'Widget Desktop e Central de Atualizações refinados: ocultação automática sem impressora vinculada, contraste revisado e layout mais limpo.',
            'Micro-animações GPU com curva suave, suporte a prefers-reduced-motion e boot acelerado diferindo serviços secundários após abertura da janela.',
        ],
        'patch' => [
            'available' => true,
            'filename' => 'ThunderTools-patch-2.2.8.asar.gz',
            'url' => 'https://thundertools.app.br/releases/ThunderTools-patch-2.2.8.asar.gz',
            'size_bytes' => 1422551,
            'sha256_gz' => '7fa0254733ceec5edce0eb4d084a878ba8a038f61b210464944b7318d3aaf8c0',
            'sha256_asar' => 'd5120b2f4ec88974f79557a8c41717f5f7cddcaf8089b5af6779bb1be0d9da40',
        ],
        'github_repo' => 'https://github.com/Kaiqxxe/ThunderTools',
        'artifacts' => [
            'setup' => [
                'label' => 'Instalador Oficial (Personalizado)',
                'filename' => 'ThunderTools.Setup.2.2.8.exe',
                'size_bytes' => 113881600,
                'size_label' => '108,6 MB',
                'sha256' => 'd40f8a4d6702af18d74d1cc4044cc908445b11d2b07652fe49c34122700f9a93',
                'url' => 'https://thundertools.app.br/releases/ThunderTools.Setup.2.2.8.exe',
            ],
            'portable' => [
                'label' => 'Versão Portátil (Sem Instalação)',
                'filename' => 'ThunderTools.2.2.8.exe',
                'size_bytes' => 74924063,
                'size_label' => '71,5 MB',
                'sha256' => '5d98d2f8da5f56d99524762a485f54c7fb0d2f69154afd9446ff5f9bdbaa7ad1',
                'url' => 'https://thundertools.app.br/releases/ThunderTools.2.2.8.exe',
            ],
        ],
    ],
];
