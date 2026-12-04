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
                'filename' => 'ThunderTools.Setup.2.1.3.exe',
                'size_bytes' => 113684480,
                'size_label' => '108,4 MB',
                'sha256' => '8c1b6d2ccedcc40b578ac82de80518d49abfe0d46c4491507ebb294705e85138',
                'url' => 'https://github.com/Kaiqxxe/ThunderTools/releases/download/Execut%C3%A1vel/ThunderTools.Setup.2.1.3.exe',
            ],
            'portable' => [
                'label' => 'Versão Portátil (Sem Instalação)',
                'filename' => 'ThunderTools.2.1.3.exe',
                'size_bytes' => 74787109,
                'size_label' => '71,3 MB',
                'sha256' => 'c21dc4759c230d760edf3998b4050553058e3c7f633d0b57ea2af6b3743300bf',
                'url' => 'https://github.com/Kaiqxxe/ThunderTools/releases/download/Execut%C3%A1vel/ThunderTools.2.1.3.exe',
            ],
        ],
    ],
];
