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
        'version' => '2.1.5',
        'release_date' => '2026-12-11',
        'min_electron_major' => 28,
        'min_patch_client_version' => '2.1.2',
        'notes' => [
            'Janela Central de Atualizações Automáticas: Sempre que uma nova versão for lançada, o ThunderTools abre automaticamente uma janela dedicada no meio da tela com o aviso completo, mesmo quando o app principal estiver minimizado ou oculto na bandeja do sistema (--autostart / System Tray).',
            'Descrição Completa Antes de Permitir: Exibe a versão instalada, a versão disponível, a data do lançamento e a lista detalhada de tudo o que foi modificado antes de você escolher Permitir e Atualizar Agora ou Agora não.',
            'Progresso Ao Vivo, Tema Sincronizado & Atalho no Tray: Barra de progresso em tempo real com opção de cancelamento seguro, adaptação automática aos temas Claro e Escuro e acesso rápido direto pelo menu do System Tray ou botão de versão no topo.',
            'Monitoramento Confiável em Segundo Plano: A checagem contínua de atualizações (4s no boot e ciclos de 20 min) passa a rodar no processo principal com isolamento IPC dedicado (updateModalPreload.js).',
        ],
        'patch' => [
            'available' => true,
            'filename' => 'ThunderTools-patch-2.1.5.asar.gz',
            'url' => 'https://thundertools.app.br/releases/ThunderTools-patch-2.1.5.asar.gz',
            'size_bytes' => 1409697,
            'sha256_gz' => 'b79972babd120e5f290997284015c86da0a7d6644b132b5cd6aff8bef7720300',
            'sha256_asar' => 'dc40fd60b2924e56798124ea3f8b336e2a0824a87a9e134a880cecf7484a5d2c',
        ],
        'github_repo' => 'https://github.com/Kaiqxxe/ThunderTools',
        'artifacts' => [
            'setup' => [
                'label' => 'Instalador Oficial (Personalizado)',
                'filename' => 'ThunderTools.Setup.2.1.5.exe',
                'size_bytes' => 113866752,
                'size_label' => '108,6 MB',
                'sha256' => '2e8fdf4738727c5e0164657ecb4691893714e7c9723f35642962b458472b936c',
                'url' => 'https://thundertools.app.br/releases/ThunderTools.Setup.2.1.5.exe',
            ],
            'portable' => [
                'label' => 'Versão Portátil (Sem Instalação)',
                'filename' => 'ThunderTools.2.1.5.exe',
                'size_bytes' => 74913688,
                'size_label' => '71,4 MB',
                'sha256' => '39c4a430e2c6ee2ac39be6ba09770d3ffb6f05b21c7372b49b2e618373a0a61b',
                'url' => 'https://thundertools.app.br/releases/ThunderTools.2.1.5.exe',
            ],
        ],
    ],
];
