# ThunderTools — Changelog

## v2.2.8 — Redesign Visual, Micro-Animações, Boot Rápido e Auto-Updater Blindado

- Auto-updater definitivo: correção da troca atômica do app.asar em apps instalados e fallback cmd, evitando retorno à versão antiga ao reabrir.
- Redesign visual completo (Fases 1-3): paleta unificada, barra lateral agrupada e os 6 cards principais enquadrados acima da dobra sem rolagem.
- Produtividade nas ferramentas: filtros locais instantâneos com destaque de busca e histórico acionável com botão Repetir.
- Widget Desktop e Central de Atualizações refinados: ocultação automática sem impressora vinculada, contraste revisado e layout mais limpo.
- Micro-animações GPU com curva suave, suporte a prefers-reduced-motion e boot acelerado diferindo serviços secundários após abertura da janela.

---

## v2.2.7 — Widget Persistente ao Minimizar

- Correção do Widget Desktop ao Minimizar: mantido sempre visível em nível flutuante quando autorizado pelo usuário, evitando que desapareça atrás de outras janelas ou ao minimizar para a bandeja.
- Posicionamento Inicial Aprimorado: ajuste da coordenada padrão do Widget para não cobrir os botões de minimizar e fechar da janela principal.

---

## v2.2.6 — Abertura Garantida, Instalador Aprimorado & Widget Sob Permissao

- Abertura Garantida Pos-Instalacao: compatibilidade completa de sandbox (--no-sandbox e sandbox: false em todas as janelas) com elevacao de administrador, recuperacao segura de instancia travada e diagnostico de boot/GPU.
- Instalador WPF Aprimorado: atalhos e inicializacao imediata ao concluir marcados por padrao, com aviso detalhado caso o executavel falhe ao abrir.
- Widget Desktop Sob Permissao: desativado por padrao em instalacoes limpas, sem ativacao forcada no assistente de impressoras e sem abertura automatica por alertas quando desligado.

---

## v2.2.5 — Estabilidade de Abertura, Isolamento de Instância & Gerador/Updater Blindados

- **Abertura Garantida do App Instalado:** Isolamento de perfil e AppUserModelId do ambiente de desenvolvimento (`ThunderTools-Dev`), prevenção contra bloqueio de lockfile e proteção do autostart no Windows (`--autostart`) para o executável oficial.
- **Foco & Instância Única Confiáveis:** Correção na condição de corrida da segunda instância durante o boot e elevação segura da janela para o primeiro plano ao reabrir pela bandeja ou atalho.
- **Auto-Updater E2E Blindado com Log & Watchdog:** Liberação explícita do lockfile antes do reinício, encerramento garantido de processos residuais que travam o `app.asar`, log dedicado (`updater.log`), limpeza do staging em `userData` e rollback automático em caso de falha.
- **Gerador de Atualizações & Instalador Consistentes:** Pipeline de build unificado garantindo exatamente o mesmo `app.asar` selado entre patch (`.asar.gz`), versão portátil e instalador WPF, verificação round-trip SHA-256, sincronização integral de versões e limpeza de entradas legadas de inicialização no Windows.

---

## v2.1.5 — Janela Central de Atualizações Automáticas no Meio da Tela

- **Janela Central de Atualizações Automáticas:** Sempre que uma nova versão for lançada, o ThunderTools abre automaticamente uma janela dedicada no meio da tela com o aviso completo, mesmo quando o app principal estiver minimizado ou oculto na bandeja do sistema (`--autostart` / System Tray).
- **Descrição Completa Antes de Permitir:** Exibe a versão instalada, a versão disponível, a data do lançamento e a lista detalhada de tudo o que foi modificado antes de você escolher **Permitir e Atualizar Agora** ou **Agora não**.
- **Progresso Ao Vivo, Tema Sincronizado & Atalho no Tray:** Barra de progresso em tempo real com opção de cancelamento seguro, adaptação automática aos temas Claro e Escuro e acesso rápido direto pelo menu do System Tray ou botão de versão no topo.
- **Monitoramento Confiável em Segundo Plano:** A checagem contínua de atualizações (`4s` no boot e ciclos de `20 min`) passa a rodar no processo principal com isolamento IPC dedicado (`updateModalPreload.js`).

---

## v2.1.4 — Widget em Tempo Real, Disponibilidade Real & ThunderIA Contextual

- **Detecção Automática em Tempo Real no Agente de Spooler:** Novo monitor contínuo sem exigir privilégio de Administrador (`Win32_PrintJob` com `StatusMask` + fallback textual) detecta trabalhos na fila em menos de 1 segundo e atualiza o Widget ao vivo.
- **Disponibilidade Real de Impressoras (TCP/IP, WSD e USB):** Validação real via Ping ICMP nativo, sonda TCP paralela (`9100`/`515`/`631`), nó Plug & Play WSD (`DAFWSDPROVIDER`) e dispositivo `USBPRINT`, eliminando falsos status "Online".
- **ThunderIA no Widget Apenas ao Detectar Erro + Animação Inline:** O botão **ThunderIA** aparece somente quando há falha no Spooler ou na Impressão, executa análise animada dentro do próprio widget, corrige falhas de software ou informa se requer intervenção técnica e libera o botão **Saber mais**.
- **Troca de Impressora, Alerta Configurável & Correção IA pelo Widget:** Seletor inline com status físico real, diagnóstico/reparo sem abrir a janela principal e opção para ativar ou silenciar alertas de erro.
- **Fila Seletiva, Ping/DHCP, Economia de Tinta 307 & Perfis CMYK:** Cancelamento individual por ID/`.SPL`, alerta de troca de IP via DHCP, checagem de impressões recentes (Event ID 307) e padrões Epson EcoTank / Canon MegaTank / HP Ink Tank integrados aos laudos HTML/PDF.
- **Janela de Atualização Transparente & Erros Amigáveis:** Ao identificar nova versão, o ThunderTools exibe automaticamente no aplicativo o resumo detalhado do que foi modificado antes de o usuário permitir a instalação.
- **Estabilidade de Layout:** Contenção responsiva de botões e cards na Manutenção Preventiva, contraste aprimorado e proteção na criação de chaves de Registro para reparos de Spooler.

---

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
