<#
  ThunderTools - Diagnostico de falha ao abrir o aplicativo
  Uso no PC com problema (PowerShell como Administrador):
    powershell -ExecutionPolicy Bypass -File .\diagnostico-abertura.ps1
    powershell -ExecutionPolicy Bypass -File .\diagnostico-abertura.ps1 -Corrigir
  -Corrigir: encerra processos ThunderTools travados (lock de instancia unica)
             e ativa o modo de compatibilidade grafica (sem aceleracao de GPU).
#>
param([switch]$Corrigir)

$ErrorActionPreference = 'SilentlyContinue'
$report = New-Object System.Collections.Generic.List[string]
function Add([string]$t) { $report.Add($t); Write-Host $t }
function Sec([string]$t) { Add ''; Add ('=' * 70); Add "  $t"; Add ('=' * 70) }
$problemas = New-Object System.Collections.Generic.List[string]

Sec 'SISTEMA'
$os = Get-CimInstance Win32_OperatingSystem
$build = [int]$os.BuildNumber
Add "Windows: $($os.Caption) | Build $build | $($os.OSArchitecture)"
if ($build -lt 10240) { $problemas.Add('Windows 7/8/8.1 NAO e suportado (Electron 28 exige Windows 10 ou superior).') }
if (-not [Environment]::Is64BitOperatingSystem) { $problemas.Add('Windows 32 bits: o ThunderTools e distribuido apenas para x64.') }
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
Add "Executando como Administrador: $isAdmin"
$ram = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1)
Add "RAM total: $ram GB | Livre: $([math]::Round($os.FreePhysicalMemory / 1MB, 1)) GB"
$tempDrive = (Get-Item $env:TEMP).PSDrive
$freeTemp = [math]::Round((Get-PSDrive $tempDrive.Name).Free / 1GB, 2)
Add "Espaco livre na unidade do TEMP ($($tempDrive.Name):): $freeTemp GB"
if ($freeTemp -lt 1) { $problemas.Add('Pouco espaco no disco do TEMP: a versao portatil precisa extrair ~300 MB ao abrir.') }
$net = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full').Release
Add ".NET Framework 4 release: $net (sensores exigem 4.7.2+ = 461808)"
if (-not $net -or $net -lt 461808) { $problemas.Add('.NET Framework 4.7.2+ ausente: sensores de temperatura nao funcionarao (nao impede abrir).') }

Sec 'VIDEO / GPU'
Get-CimInstance Win32_VideoController | ForEach-Object { Add "GPU: $($_.Name) | Driver $($_.DriverVersion) ($($_.DriverDate))" }
if ($env:SESSIONNAME -like 'RDP*') { Add 'Sessao via Area de Trabalho Remota detectada.'; $problemas.Add('Sessao RDP: se a janela ficar branca, use o modo de compatibilidade grafica (-Corrigir).') }

Sec 'PROCESSOS THUNDERTOOLS EM EXECUCAO'
$procs = Get-Process | Where-Object { $_.ProcessName -like 'ThunderTools*' }
if ($procs) {
  $procs | ForEach-Object { Add "PID $($_.Id) | $($_.ProcessName) | Janela: '$($_.MainWindowTitle)' | Inicio: $($_.StartTime)" }
  $semJanela = @($procs | Where-Object { -not $_.MainWindowTitle })
  if ($semJanela.Count -eq $procs.Count) { $problemas.Add('ThunderTools ja esta rodando SEM janela (bandeja/processo travado). Novos cliques sao ignorados pelo bloqueio de instancia unica.') }
} else { Add 'Nenhum processo em execucao.' }

Sec 'LOGS DO APLICATIVO'
foreach ($dirName in 'ThunderTools', 'thundertools') {
  $logDir = Join-Path $env:APPDATA "$dirName\logs"
  if (Test-Path $logDir) {
    foreach ($f in 'boot-error.log', 'main.log', 'updater.log') {
      $p = Join-Path $logDir $f
      if (Test-Path $p) { Add "--- $p (ultimas linhas)"; Get-Content $p -Tail 40 -Encoding UTF8 | ForEach-Object { Add "  $_" } }
    }
    break
  }
}
$flag = Join-Path $env:APPDATA 'ThunderTools\gpu-safe-mode.flag'
Add "Modo compatibilidade grafica ativo: $(Test-Path $flag)"

Sec 'WINDOWS DEFENDER / ANTIVIRUS'
$threats = Get-MpThreatDetection | Where-Object { ($_.Resources -join ' ') -match 'ThunderTools|tt-sensors|app\.asar' }
if ($threats) {
  $threats | ForEach-Object { Add "Detectado em $($_.InitialDetectionTime): $($_.Resources -join '; ')" }
  $problemas.Add('O antivirus bloqueou/quarentenou arquivos do ThunderTools. Restaure e adicione exclusao para a pasta do app.')
} else { Add 'Nenhuma deteccao do Defender relacionada ao ThunderTools.' }
Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct | ForEach-Object { Add "Antivirus instalado: $($_.displayName)" }

Sec 'VISUALIZADOR DE EVENTOS (ultimos 7 dias)'
$ev = Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Level = 1, 2; StartTime = (Get-Date).AddDays(-7) } -MaxEvents 400 |
  Where-Object { $_.Message -match 'ThunderTools' } | Select-Object -First 10
if ($ev) {
  $ev | ForEach-Object { Add "[$($_.TimeCreated)] $($_.ProviderName) ID $($_.Id): $(($_.Message -split "`n" | Select-Object -First 6) -join ' | ')" }
  $problemas.Add('Ha falhas do ThunderTools.exe registradas no Visualizador de Eventos (ver acima).')
} else { Add 'Nenhum evento de falha do ThunderTools.' }

if ($Corrigir) {
  Sec 'CORRECOES APLICADAS'
  if ($procs) { $procs | Stop-Process -Force; Add 'Processos ThunderTools travados encerrados.' }
  New-Item -ItemType Directory -Force -Path (Split-Path $flag) | Out-Null
  Set-Content -Path $flag -Value "manual $(Get-Date -Format s)" -Encoding UTF8
  Add 'Modo de compatibilidade grafica ativado (apague gpu-safe-mode.flag para desfazer).'
}

Sec 'RESUMO'
if ($problemas.Count) { $problemas | ForEach-Object { Add " [!] $_" } } else { Add ' Nenhum problema evidente encontrado. Envie este relatorio ao suporte.' }

$out = Join-Path $env:TEMP "ThunderTools-diagnostico-$(Get-Date -Format yyyyMMdd-HHmmss).txt"
[System.IO.File]::WriteAllLines($out, $report, (New-Object System.Text.UTF8Encoding($true)))
Add ''
Add "Relatorio salvo em: $out"
Start-Process notepad.exe $out
