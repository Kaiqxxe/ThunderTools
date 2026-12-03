# ThunderTools — Changelog

## v2.1.3 — Modo "Começar a registrar" para Laudos & Nova Logo Oficial (Patch Leve)

- **Gravação de Sessão de Diagnóstico ("Começar a registrar"):** Botão dedicado no topo do aplicativo e na aba Início que grava automaticamente todos os testes, diagnósticos, reparos e análises da Thunder IA executados a partir daquele momento — com categoria, duração, status exato e evidência real medida.
- **Painel de Bancada & Verificações Manuais:** Novo modal de gerenciamento da sessão para revisar os testes gravados em tempo real, remover itens indesejados e registrar verificações físicas manuais (ex.: troca de pasta térmica, limpeza interna).
- **Laudos Auditados sem Preenchimento Genérico:** Integração direta nos 3 formatos oficiais — **Ordem de Serviço (PDF/HTML)** exibe exclusivamente os testes reais da sessão gravada, enquanto o **Laudo Simplificado** e o **Dossiê Técnico** ganham seções dedicadas com as evidências medidas na bancada.
- **Identidade Oficial & Polish de Modais:** Nova logo oficial do ThunderTools no cabeçalho do aplicativo e correção no posicionamento do botão fechar (`X`) nos modais de detalhes.

---

## v2.1.2 — Auto-Updater Blindado & Escopo Estrito da Thunder IA

- **Correção Definitiva do Erro `Invalid package` no Auto-Updater:** Uso de `original-fs` nativo sem hook virtual ASAR, gravação de staging como `app.asar.staged`, espera ativa por processos filhos do executável e cópia prévia no mesmo volume (`.new`) antes da troca atômica com backup e rollback automático.
- **Compatibilidade Inteligente na API de Update:** Clientes em `v2.1.0` são direcionados automaticamente para o instalador completo da `v2.1.2`, enquanto clientes `>= v2.1.2` aplicam patches incrementais leves (`~1,15 MB`) direto pelo app.
- **Thunder IA Estrita & Card Limpo de Recusa:** Mantém todas as blindagens anti-jailbreak e resposta focada exclusivamente em Windows, hardware e manutenções.

---

## v2.1.1 — Blindagem de Escopo da Thunder IA (Patch Leve)

- **Escopo Estrito de Sistema e Manutenção:** Treinamento reforçado da Thunder IA com proteção anti-jailbreak e pré-filtro determinístico local para responder exclusivamente sobre o sistema Windows, hardware e manutenções do computador.
- **Card Limpo de Recusa:** Perguntas fora de contexto agora exibem apenas um único card objetivo informando que a IA não pode responder sobre o assunto, sem cards secundários nem poluição no histórico de manutenção.

---

## v2.1.0 — Novo Padrão Editorial de PDFs & Auto-Atualização Rápida (~1 MB)

- **Auto-Atualização Incremental por Patch (`app.asar.gz` ~1,1 MB):** A partir da v2.1.0, novas atualizações chegam direto dentro do ThunderTools sem precisar baixar o instalador completo nem reinstalar — com dupla verificação criptográfica SHA-256, validação estrutural do pacote ASAR, backup `.bak` e rollback automático em caso de falha.
- **Novo Design Editorial Corporativo em Todos os PDFs e HTMLs:** Ordem de Serviço, Laudo de Saúde Simplificado e Dossiê Técnico de Auditoria redesenhados em padrão A4 de alto contraste, econômico em tinta, com tipografia `Inter` + `JetBrains Mono`, medidores visuais de disco/RAM e checklist técnico categorizado.
- **Controle Inteligente de Ambiente:** Detecção automática de versão Instalada, Portátil ou compatibilidade de runtime Electron, além de botão de atualização discreto direto na barra superior.

---

## v2.0.5 — Thunder IA 2.0, Novo Design System, Cofre Seguro & Back-end Otimizado

- **Thunder IA 2.0 (Respostas Diretas + Leitura Real de Hardware):** Novo layout com foco principal na consulta, gaveta expansível de modelos gratuitos com fallback automático, cartões de resposta direta e leitura exata de pentes físicos de RAM, slots livres e limite SMBIOS sem alucinações.
- **Cofre Criptográfico & Proxy Corporativo:** Chave da Thunder IA protegida em cofre local `AES-256-GCM + PBKDF2-SHA256`, chaves personalizadas cifradas com Windows DPAPI (`safeStorage`) e requisições via `electron.net.fetch` com suporte nativo a proxies e certificados corporativos.
- **Modais Premium Unificados (Dark & Light):** Redesign completo de todas as janelas modais com melhor hierarquia visual, filtros rápidos no Gerenciador de Inicialização e assinatura de Responsável Técnico configurável nos laudos PDF/HTML.
- **Auditoria e Limpeza Profunda do Back-end:** Eliminação de condições de corrida em comandos simultâneos, encerramento limpo de processos filhos, remoção de `systeminformation` (substituído por rede/gateway nativos em ~220ms), correção do Speed Test em PT-BR e filtragem de discos locais (`DriveType=3`) na telemetria.

---

## v1.1.2 — Instalador Exclusivo, Blindagem & Estabilidade

- **Instalador e Desinstalador Exclusivos (WPF Nativo):** Assistente visual personalizado no tema escuro/índigo do ThunderTools com escolha de pasta, verificação de espaço livre em disco, seleção de atalhos e desinstalador dedicado integrado ao Windows.
- **Splash Screen & Identidade do Executável:** Tela de inicialização própria na abertura, ícones multi-resolução (16px a 256px) e metadados oficiais PE do Windows.
- **Blindagem das Funções de Risco & Windows 11 24H2:** Classificação de segurança em camadas na Thunder IA, proteção contra junções NTFS na limpeza de temporários, substituição do legado `wmic` por cmdlets nativos PowerShell, backup/restauração de drivers com Ponto de Restauração e driver térmico PawnIO 100% opcional.
- **Janela Única de Progresso & Autodiagnóstico Estável:** Corrigida a abertura de janelas flutuantes duplicadas e o fechamento precoce dos modais de diagnóstico e Smart Care ao iniciar serviços como `SFC` e `DISM`.

---

## v1.1.1 — Thunder IA, Laudos & Ferramentas Pro

- **Thunder IA Integrada:** Análise inteligente de logs de eventos, BSOD e causa raiz com barra de progresso em tempo real nos comandos sugeridos e priorização segura de `SFC` antes de `DISM`.
- **Gerador de Laudos & O.S.:** Exportação profissional em PDF e HTML com inventário de hardware e histórico do atendimento.
- **Novas Ferramentas Técnicas:** Diagnóstico de Memória RAM, Backup de Drivers, Speedtest, Benchmark DNS, Info de Rede com exportação em `.txt`, Aba Programas (Winget) e Busca Rápida (`Ctrl + K`).
- **Dashboards em Tempo Real:** Monitoramento ao vivo de CPU, RAM, Temperatura e Saúde do Sistema.

---

## v1.1.0 — Expansão de Abas, UX & Parsers Inteligentes

- **Novas Abas:** Segurança (Windows Defender, Firewall, portas e conexões), Avançado (DNS rápido, TRIM em SSD, limpeza WinSxS e Ponto de Restauração), Histórico local persistente e Favoritos.
- **Experiência Visual:** Alternância entre Tema Escuro e Claro, microanimações, indicadores gráficos de CPU/RAM e mais de 30 parsers inteligentes para formatação legível das saídas do Windows.

---

## v1.0.0 — Versão Inicial

- 6 abas principais (*Impressão, Windows Update, Desempenho, Disco, Rede e Sistema*) com 30 ferramentas essenciais de manutenção.
- Sistema de notificações flutuantes (toasts) e monitoramento inicial de CPU, RAM e clock em tempo real.
