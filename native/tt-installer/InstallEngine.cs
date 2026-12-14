using Microsoft.Win32;
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace TTInstaller
{
    internal sealed class InstallProgress
    {
        public int Percent { get; set; }
        public string Stage { get; set; }
        public string Detail { get; set; }
    }

    internal sealed class InstallOptions
    {
        public string InstallDir { get; set; }
        public bool CreateDesktopShortcut { get; set; } = true;
        public bool CreateStartMenuShortcut { get; set; } = true;
    }

    internal sealed class UninstallOptions
    {
        public string InstallDir { get; set; }
        public bool RemoveAppData { get; set; } = false;
    }

    internal static class InstallEngine
    {
        public const string AppId = "com.thundertools.app";
        public const string AppName = "ThunderTools";
        public const string AppExeName = "ThunderTools.exe";
        public const string UninstallerExeName = "Uninstall ThunderTools.exe";
        public const string PortalUrl = "https://thundertools.app.br";
        public const string HelpUrl = "https://thundertools.app.br/#faq";
        public const string UpdateUrl = "https://thundertools.app.br/#download";
        public const string AppDescription = "Suíte oficial de diagnóstico, telemetria e manutenção segura para Windows";
        public const long EstimatedRequiredBytes = 300L * 1024L * 1024L; // ~300 MB margem segura

        private const string UninstallRegBase = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall";
        private const string UninstallKeyPath = UninstallRegBase + @"\" + AppId;

        public static string GetAppVersion()
        {
            var attr = Assembly.GetExecutingAssembly()
                .GetCustomAttribute<AssemblyInformationalVersionAttribute>();
            if (attr != null && !string.IsNullOrWhiteSpace(attr.InformationalVersion))
            {
                return attr.InformationalVersion.Split('+')[0].Trim();
            }
            var v = Assembly.GetExecutingAssembly().GetName().Version;
            return v != null ? $"{v.Major}.{v.Minor}.{v.Build}" : "2.1.0";
        }

        public static string GetDefaultInstallDir()
        {
            // Se já houver instalação registrada, reutiliza o diretório existente
            string existing = DetectExistingInstallDir();
            if (!string.IsNullOrWhiteSpace(existing))
            {
                return existing;
            }
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), AppName);
        }

        public static string DetectExistingInstallDir()
        {
            // 1. Verifica chave oficial HKLM
            string fromHklm = ReadInstallLocation(RegistryHive.LocalMachine, UninstallKeyPath);
            if (!string.IsNullOrWhiteSpace(fromHklm)) return fromHklm;

            // 2. Verifica se o próprio desinstalador está rodando de dentro de uma pasta do ThunderTools
            try
            {
                string exeDir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
                if (!string.IsNullOrWhiteSpace(exeDir) &&
                    (File.Exists(Path.Combine(exeDir, AppExeName)) || File.Exists(Path.Combine(exeDir, UninstallerExeName))))
                {
                    if (string.Equals(Path.GetFileName(exeDir.TrimEnd('\\')), AppName, StringComparison.OrdinalIgnoreCase))
                    {
                        return exeDir;
                    }
                }
            }
            catch { }

            return null;
        }

        private static string ReadInstallLocation(RegistryHive hive, string subKeyPath)
        {
            try
            {
                using (var baseKey = RegistryKey.OpenBaseKey(hive, RegistryView.Registry64))
                using (var key = baseKey.OpenSubKey(subKeyPath, false))
                {
                    var val = key?.GetValue("InstallLocation") as string;
                    if (!string.IsNullOrWhiteSpace(val))
                    {
                        return val.Trim().Trim('"');
                    }
                }
            }
            catch { }
            return null;
        }

        public static string NormalizeInstallDir(string rawPath)
        {
            if (string.IsNullOrWhiteSpace(rawPath))
            {
                return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), AppName);
            }

            string trimmed = rawPath.Trim().Trim('"');
            string full = Path.GetFullPath(trimmed).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);

            // Garante subpasta ThunderTools para que a instalação e desinstalação fiquem sempre isoladas
            string leaf = Path.GetFileName(full);
            if (!string.Equals(leaf, AppName, StringComparison.OrdinalIgnoreCase))
            {
                full = Path.Combine(full, AppName);
            }

            return full;
        }

        public static bool ValidateInstallDir(string rawPath, out string normalizedPath, out string errorMessage)
        {
            normalizedPath = null;
            errorMessage = null;

            if (string.IsNullOrWhiteSpace(rawPath))
            {
                errorMessage = "Selecione uma pasta de instalação válida.";
                return false;
            }

            try
            {
                normalizedPath = NormalizeInstallDir(rawPath);
                string root = Path.GetPathRoot(normalizedPath);
                if (string.IsNullOrWhiteSpace(root) || string.Equals(normalizedPath, root.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
                {
                    errorMessage = "Não é permitido instalar diretamente na raiz do disco.";
                    return false;
                }

                string winDir = Environment.GetFolderPath(Environment.SpecialFolder.Windows).TrimEnd('\\');
                if (normalizedPath.StartsWith(winDir + "\\", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(normalizedPath, winDir, StringComparison.OrdinalIgnoreCase))
                {
                    errorMessage = "Não é permitido instalar dentro da pasta do sistema Windows.";
                    return false;
                }

                var drive = new DriveInfo(root);
                if (!drive.IsReady)
                {
                    errorMessage = $"A unidade {root} não está pronta ou disponível.";
                    return false;
                }

                if (drive.AvailableFreeSpace < EstimatedRequiredBytes)
                {
                    errorMessage = $"Espaço insuficiente em {root}. Necessário pelo menos {FormatSize(EstimatedRequiredBytes)}.";
                    return false;
                }

                return true;
            }
            catch (Exception ex)
            {
                errorMessage = "Caminho de instalação inválido: " + ex.Message;
                return false;
            }
        }

        public static long GetAvailableFreeSpace(string path)
        {
            try
            {
                string root = Path.GetPathRoot(Path.GetFullPath(path));
                if (!string.IsNullOrWhiteSpace(root))
                {
                    var drive = new DriveInfo(root);
                    if (drive.IsReady) return drive.AvailableFreeSpace;
                }
            }
            catch { }
            return -1;
        }

        public static string FormatSize(long bytes)
        {
            if (bytes < 0) return "Indisponível";
            if (bytes >= 1024L * 1024L * 1024L)
                return $"{bytes / (1024.0 * 1024.0 * 1024.0):N1} GB";
            return $"{bytes / (1024.0 * 1024.0):N0} MB";
        }

        public static string LoadLicenseText()
        {
            try
            {
                var asm = Assembly.GetExecutingAssembly();
                using (var stream = asm.GetManifestResourceStream("TTInstaller.license_pt.txt"))
                {
                    if (stream != null)
                    {
                        using (var reader = new StreamReader(stream, Encoding.UTF8, true))
                        {
                            return reader.ReadToEnd().TrimStart('\uFEFF');
                        }
                    }
                }
            }
            catch { }
            return "ThunderTools — Termos de Uso e Transparência\r\nPortal oficial: https://thundertools.app.br";
        }

        public static bool HasEmbeddedPayload()
        {
            var asm = Assembly.GetExecutingAssembly();
            return asm.GetManifestResourceInfo("TTInstaller.payload.zip") != null;
        }

        public static async Task InstallAsync(InstallOptions options, IProgress<InstallProgress> progress, CancellationToken ct)
        {
            await Task.Run(() =>
            {
                if (!ValidateInstallDir(options.InstallDir, out string installDir, out string err))
                {
                    throw new InvalidOperationException(err);
                }

                options.InstallDir = installDir;
                string version = GetAppVersion();

                progress?.Report(new InstallProgress
                {
                    Percent = 4,
                    Stage = "Preparando ambiente...",
                    Detail = "Verificando instâncias em execução do ThunderTools"
                });

                StopRunningAppProcesses(installDir);
                ct.ThrowIfCancellationRequested();

                progress?.Report(new InstallProgress
                {
                    Percent = 10,
                    Stage = "Preparando pasta de destino...",
                    Detail = installDir
                });

                Directory.CreateDirectory(installDir);

                var asm = Assembly.GetExecutingAssembly();
                using (var payloadStream = asm.GetManifestResourceStream("TTInstaller.payload.zip"))
                {
                    if (payloadStream == null)
                    {
                        throw new InvalidOperationException("Pacote interno de instalação não encontrado neste executável.");
                    }

                    using (var archive = new ZipArchive(payloadStream, ZipArchiveMode.Read, leaveOpen: false))
                    {
                        var fileEntries = archive.Entries
                            .Where(e => !string.IsNullOrEmpty(e.Name))
                            .ToList();

                        long totalBytes = fileEntries.Sum(e => Math.Max(1L, e.Length));
                        long extractedBytes = 0;
                        int totalFiles = fileEntries.Count;
                        int fileIndex = 0;

                        string destRoot = Path.GetFullPath(installDir);
                        if (!destRoot.EndsWith(Path.DirectorySeparatorChar.ToString()))
                        {
                            destRoot += Path.DirectorySeparatorChar;
                        }

                        byte[] buffer = new byte[81920];

                        foreach (var entry in fileEntries)
                        {
                            ct.ThrowIfCancellationRequested();
                            fileIndex++;

                            string relativePath = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                            string fullTargetPath = Path.GetFullPath(Path.Combine(installDir, relativePath));

                            // Proteção rigorosa contra ZipSlip
                            if (!fullTargetPath.StartsWith(destRoot, StringComparison.OrdinalIgnoreCase))
                            {
                                throw new InvalidOperationException($"Entrada inválida detectada no pacote: {entry.FullName}");
                            }

                            string targetDir = Path.GetDirectoryName(fullTargetPath);
                            if (!string.IsNullOrEmpty(targetDir))
                            {
                                Directory.CreateDirectory(targetDir);
                            }

                            ExtractEntryWithRetry(entry, fullTargetPath, buffer);
                            extractedBytes += Math.Max(1L, entry.Length);

                            int pct = 12 + (int)Math.Round((extractedBytes * 74.0) / Math.Max(1L, totalBytes));
                            progress?.Report(new InstallProgress
                            {
                                Percent = Math.Min(86, pct),
                                Stage = $"Extraindo arquivos ({fileIndex} de {totalFiles})...",
                                Detail = entry.FullName
                            });
                        }
                    }
                }

                ct.ThrowIfCancellationRequested();

                // 2. Grava o desinstalador leve dedicado (~250 KB)
                progress?.Report(new InstallProgress
                {
                    Percent = 88,
                    Stage = "Configurando desinstalador oficial...",
                    Detail = UninstallerExeName
                });

                string uninstallerPath = Path.Combine(installDir, UninstallerExeName);
                using (var uninstStream = asm.GetManifestResourceStream("TTInstaller.uninstaller.exe"))
                {
                    if (uninstStream != null)
                    {
                        WriteStreamWithRetry(uninstStream, uninstallerPath);
                    }
                    else
                    {
                        // Fallback: copia o próprio executável se compilado sem pass separado
                        File.Copy(Assembly.GetExecutingAssembly().Location, uninstallerPath, true);
                    }
                }

                // 3. Cria atalhos nativos
                progress?.Report(new InstallProgress
                {
                    Percent = 92,
                    Stage = "Criando atalhos oficiais...",
                    Detail = "Menu Iniciar e Área de Trabalho"
                });

                string appExePath = Path.Combine(installDir, AppExeName);
                if (options.CreateStartMenuShortcut)
                {
                    string commonStartMenu = Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms);
                    string startMenuLnk = Path.Combine(commonStartMenu, $"{AppName}.lnk");
                    ShellHelpers.CreateShortcut(startMenuLnk, appExePath, installDir, AppDescription, appExePath);
                }

                if (options.CreateDesktopShortcut)
                {
                    string desktopDir = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                    string desktopLnk = Path.Combine(desktopDir, $"{AppName}.lnk");
                    ShellHelpers.CreateShortcut(desktopLnk, appExePath, installDir, AppDescription, appExePath);
                }

                // 4. Registra em Aplicativos Instalados do Windows + limpa legado NSIS duplicado
                progress?.Report(new InstallProgress
                {
                    Percent = 96,
                    Stage = "Registrando no Windows...",
                    Detail = "Configurações → Aplicativos Instalados"
                });

                CleanupLegacyNsisUninstallEntries();
                CleanupStaleAutostartEntries(removeComEntry: false, installedExePath: appExePath);
                RegisterUninstallEntry(installDir, appExePath, uninstallerPath, version);
                ShellHelpers.NotifyShellAssociationChanged();

                progress?.Report(new InstallProgress
                {
                    Percent = 100,
                    Stage = "Instalação concluída!",
                    Detail = $"ThunderTools v{version} pronto para uso"
                });
            }, ct);
        }

        public static async Task UninstallAsync(UninstallOptions options, IProgress<InstallProgress> progress)
        {
            await Task.Run(() =>
            {
                string installDir = options.InstallDir;
                if (string.IsNullOrWhiteSpace(installDir))
                {
                    installDir = DetectExistingInstallDir();
                }

                if (string.IsNullOrWhiteSpace(installDir) || !IsSafeThunderToolsDirectory(installDir))
                {
                    throw new InvalidOperationException("Não foi possível validar a pasta de instalação do ThunderTools para remoção segura.");
                }

                progress?.Report(new InstallProgress
                {
                    Percent = 15,
                    Stage = "Encerrando processos ativos...",
                    Detail = "Verificando se o ThunderTools está aberto"
                });

                StopRunningAppProcesses(installDir);

                progress?.Report(new InstallProgress
                {
                    Percent = 35,
                    Stage = "Removendo atalhos...",
                    Detail = "Área de Trabalho e Menu Iniciar"
                });

                TryDeleteShortcuts();

                progress?.Report(new InstallProgress
                {
                    Percent = 55,
                    Stage = "Removendo arquivos do aplicativo...",
                    Detail = installDir
                });

                string selfPath = Path.GetFullPath(Assembly.GetExecutingAssembly().Location);
                DeleteDirectoryContentsExceptSelf(installDir, selfPath);

                if (options.RemoveAppData)
                {
                    progress?.Report(new InstallProgress
                    {
                        Percent = 78,
                        Stage = "Removendo preferências locais...",
                        Detail = "%AppData%\\thundertools"
                    });

                    string appDataDir = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                        "thundertools");
                    if (Directory.Exists(appDataDir))
                    {
                        try { Directory.Delete(appDataDir, true); } catch { }
                    }
                }

                progress?.Report(new InstallProgress
                {
                    Percent = 90,
                    Stage = "Limpando registro do Windows...",
                    Detail = "Aplicativos Instalados"
                });

                RemoveUninstallEntries();
                CleanupStaleAutostartEntries(removeComEntry: true, installedExePath: null);
                ShellHelpers.NotifyShellAssociationChanged();

                progress?.Report(new InstallProgress
                {
                    Percent = 100,
                    Stage = "Desinstalação concluída!",
                    Detail = "ThunderTools removido com segurança"
                });
            });
        }

        public static void ScheduleSelfCleanupIfInsideInstallDir(string installDir)
        {
            try
            {
                if (string.IsNullOrWhiteSpace(installDir) || !IsSafeThunderToolsDirectory(installDir))
                    return;

                string selfPath = Path.GetFullPath(Assembly.GetExecutingAssembly().Location);
                string normInstall = Path.GetFullPath(installDir).TrimEnd('\\');
                if (!selfPath.StartsWith(normInstall + "\\", StringComparison.OrdinalIgnoreCase))
                    return;

                string args = $"/C ping -n 3 127.0.0.1 >nul & del /f /q \"{selfPath}\" >nul 2>&1 & rd /s /q \"{normInstall}\" >nul 2>&1";
                var psi = new ProcessStartInfo
                {
                    FileName = "cmd.exe",
                    Arguments = args,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                };
                Process.Start(psi);
            }
            catch { }
        }

        public static bool LaunchInstalledApp(string installDir, out string error)
        {
            error = null;
            try
            {
                string exePath = Path.Combine(installDir, AppExeName);
                if (!File.Exists(exePath))
                {
                    error = $"Executável não encontrado em:\n{exePath}";
                    return false;
                }
                Process.Start(new ProcessStartInfo
                {
                    FileName = exePath,
                    WorkingDirectory = installDir,
                    UseShellExecute = true
                });
                return true;
            }
            catch (Exception ex)
            {
                error = ex.Message;
                return false;
            }
        }

        private static bool IsSafeThunderToolsDirectory(string dir)
        {
            try
            {
                string full = Path.GetFullPath(dir).TrimEnd('\\');
                string root = Path.GetPathRoot(full)?.TrimEnd('\\');
                if (string.IsNullOrWhiteSpace(root) || string.Equals(full, root, StringComparison.OrdinalIgnoreCase))
                    return false;

                string leaf = Path.GetFileName(full);
                if (!string.Equals(leaf, AppName, StringComparison.OrdinalIgnoreCase))
                    return false;

                string regLoc = ReadInstallLocation(RegistryHive.LocalMachine, UninstallKeyPath);
                if (!string.IsNullOrWhiteSpace(regLoc) &&
                    string.Equals(Path.GetFullPath(regLoc).TrimEnd('\\'), full, StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }

                return File.Exists(Path.Combine(full, AppExeName)) ||
                       File.Exists(Path.Combine(full, UninstallerExeName));
            }
            catch
            {
                return false;
            }
        }

        private static void DeleteDirectoryContentsExceptSelf(string dir, string selfFullPath)
        {
            if (!Directory.Exists(dir)) return;

            foreach (var sub in Directory.GetDirectories(dir))
            {
                try { Directory.Delete(sub, true); } catch { }
            }

            foreach (var file in Directory.GetFiles(dir))
            {
                string fp = Path.GetFullPath(file);
                if (string.Equals(fp, selfFullPath, StringComparison.OrdinalIgnoreCase))
                    continue;

                try
                {
                    File.SetAttributes(fp, FileAttributes.Normal);
                    File.Delete(fp);
                }
                catch { }
            }
        }

        private static void ExtractEntryWithRetry(ZipArchiveEntry entry, string targetPath, byte[] buffer)
        {
            for (int attempt = 1; attempt <= 5; attempt++)
            {
                try
                {
                    using (var src = entry.Open())
                    using (var dst = new FileStream(targetPath, FileMode.Create, FileAccess.Write, FileShare.None))
                    {
                        int read;
                        while ((read = src.Read(buffer, 0, buffer.Length)) > 0)
                        {
                            dst.Write(buffer, 0, read);
                        }
                    }
                    try
                    {
                        if (entry.LastWriteTime.Year >= 1980)
                        {
                            File.SetLastWriteTime(targetPath, entry.LastWriteTime.LocalDateTime);
                        }
                    }
                    catch { }
                    return;
                }
                catch (IOException) when (attempt < 5)
                {
                    Thread.Sleep(250 * attempt);
                }
                catch (UnauthorizedAccessException) when (attempt < 5)
                {
                    try { File.SetAttributes(targetPath, FileAttributes.Normal); } catch { }
                    Thread.Sleep(250 * attempt);
                }
            }
        }

        private static void WriteStreamWithRetry(Stream src, string targetPath)
        {
            for (int attempt = 1; attempt <= 4; attempt++)
            {
                try
                {
                    if (src.CanSeek) src.Position = 0;
                    using (var dst = new FileStream(targetPath, FileMode.Create, FileAccess.Write, FileShare.None))
                    {
                        src.CopyTo(dst);
                    }
                    return;
                }
                catch (IOException) when (attempt < 4)
                {
                    Thread.Sleep(250 * attempt);
                }
            }
        }

        private static void StopRunningAppProcesses(string installDir)
        {
            int currentPid = Process.GetCurrentProcess().Id;
            var targets = new[] { "ThunderTools", "tt-sensors" };

            foreach (var name in targets)
            {
                try
                {
                    var procs = Process.GetProcessesByName(name);
                    foreach (var p in procs)
                    {
                        if (p.Id == currentPid) continue;
                        try
                        {
                            if (p.MainWindowHandle != IntPtr.Zero)
                            {
                                p.CloseMainWindow();
                                if (p.WaitForExit(1500)) continue;
                            }
                            if (!p.HasExited)
                            {
                                p.Kill();
                                p.WaitForExit(3000);
                            }
                        }
                        catch { }
                        finally { p.Dispose(); }
                    }
                }
                catch { }
            }
        }

        private static void RegisterUninstallEntry(string installDir, string appExePath, string uninstallerPath, string version)
        {
            long totalSizeBytes = 0;
            try
            {
                totalSizeBytes = Directory.EnumerateFiles(installDir, "*", SearchOption.AllDirectories)
                    .Sum(f => new FileInfo(f).Length);
            }
            catch { }

            int estimatedKb = (int)Math.Max(1, totalSizeBytes / 1024L);

            using (var baseKey = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
            using (var key = baseKey.CreateSubKey(UninstallKeyPath, true))
            {
                key.SetValue("DisplayName", $"{AppName} {version}", RegistryValueKind.String);
                key.SetValue("DisplayVersion", version, RegistryValueKind.String);
                key.SetValue("Publisher", AppName, RegistryValueKind.String);
                key.SetValue("DisplayIcon", $"\"{appExePath}\",0", RegistryValueKind.String);
                key.SetValue("InstallLocation", installDir, RegistryValueKind.String);
                key.SetValue("UninstallString", $"\"{uninstallerPath}\" --uninstall", RegistryValueKind.String);
                key.SetValue("QuietUninstallString", $"\"{uninstallerPath}\" --uninstall --silent", RegistryValueKind.String);
                key.SetValue("URLInfoAbout", PortalUrl, RegistryValueKind.String);
                key.SetValue("HelpLink", HelpUrl, RegistryValueKind.String);
                key.SetValue("URLUpdateInfo", UpdateUrl, RegistryValueKind.String);
                key.SetValue("Comments", AppDescription, RegistryValueKind.String);
                key.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"), RegistryValueKind.String);
                key.SetValue("EstimatedSize", estimatedKb, RegistryValueKind.DWord);
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
        }

        private static void CleanupLegacyNsisUninstallEntries()
        {
            // Remove entradas antigas do NSIS (HKCU ou HKLM) para evitar duplicidade em Aplicativos Instalados
            foreach (var hive in new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine })
            {
                try
                {
                    using (var baseKey = RegistryKey.OpenBaseKey(hive, RegistryView.Registry64))
                    using (var uninstallRoot = baseKey.OpenSubKey(UninstallRegBase, true))
                    {
                        if (uninstallRoot == null) continue;
                        foreach (var subName in uninstallRoot.GetSubKeyNames())
                        {
                            if (hive == RegistryHive.LocalMachine &&
                                string.Equals(subName, AppId, StringComparison.OrdinalIgnoreCase))
                                continue;

                            using (var sub = uninstallRoot.OpenSubKey(subName, false))
                            {
                                var displayName = sub?.GetValue("DisplayName") as string;
                                if (!string.IsNullOrEmpty(displayName) &&
                                    displayName.StartsWith(AppName, StringComparison.OrdinalIgnoreCase))
                                {
                                    try { uninstallRoot.DeleteSubKeyTree(subName, false); } catch { }
                                }
                            }
                        }
                    }
                }
                catch { }
            }
        }

        private static void RemoveUninstallEntries()
        {
            foreach (var hive in new[] { RegistryHive.LocalMachine, RegistryHive.CurrentUser })
            {
                try
                {
                    using (var baseKey = RegistryKey.OpenBaseKey(hive, RegistryView.Registry64))
                    {
                        baseKey.DeleteSubKeyTree(UninstallKeyPath, false);
                    }
                }
                catch { }
            }
            CleanupLegacyNsisUninstallEntries();
        }

        private static void CleanupStaleAutostartEntries(bool removeComEntry, string installedExePath)
        {
            const string runSubKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
            try
            {
                using (var runKey = Registry.CurrentUser.OpenSubKey(runSubKey, true))
                {
                    if (runKey == null) return;

                    // Remove entrada legada sem AppUserModelId (v2.1.3 e anteriores)
                    try { runKey.DeleteValue("electron.app.ThunderTools", false); } catch { }

                    var existingCom = runKey.GetValue(AppId) as string;
                    if (!string.IsNullOrEmpty(existingCom))
                    {
                        if (removeComEntry)
                        {
                            try { runKey.DeleteValue(AppId, false); } catch { }
                        }
                        else if (!string.IsNullOrWhiteSpace(installedExePath))
                        {
                            // Corrige se apontava para pasta dist/win-unpacked de desenvolvimento ou outra pasta antiga
                            bool pointsToRepoBuild = existingCom.IndexOf(@"\win-unpacked\", StringComparison.OrdinalIgnoreCase) >= 0;
                            bool pointsElsewhere = existingCom.IndexOf(installedExePath, StringComparison.OrdinalIgnoreCase) < 0;
                            if (pointsToRepoBuild || pointsElsewhere)
                            {
                                try
                                {
                                    runKey.SetValue(AppId, $"\"{installedExePath}\" --autostart", RegistryValueKind.String);
                                }
                                catch { }
                            }
                        }
                    }
                }
            }
            catch { }
        }

        private static void TryDeleteShortcuts()
        {
            var candidates = new List<string>
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms), $"{AppName}.lnk"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), $"{AppName}.lnk"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), $"{AppName}.lnk"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory), $"{AppName}.lnk")
            };

            foreach (var lnk in candidates)
            {
                try
                {
                    if (File.Exists(lnk)) File.Delete(lnk);
                }
                catch { }
            }
        }
    }
}
