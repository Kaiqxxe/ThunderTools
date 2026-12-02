using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Windows;

namespace TTInstaller
{
    public partial class App : Application
    {
        protected override async void OnStartup(StartupEventArgs e)
        {
            base.OnStartup(e);

            bool forceUninstall =
#if ROLE_UNINSTALLER
                true;
#else
                false;
#endif
            bool silent = false;
            string customDir = null;
            string previewDir = null;

            foreach (var arg in e.Args ?? Array.Empty<string>())
            {
                if (string.Equals(arg, "--uninstall", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(arg, "/uninstall", StringComparison.OrdinalIgnoreCase))
                {
                    forceUninstall = true;
                }
                else if (string.Equals(arg, "--silent", StringComparison.OrdinalIgnoreCase) ||
                         string.Equals(arg, "/S", StringComparison.OrdinalIgnoreCase))
                {
                    silent = true;
                }
                else if (arg.StartsWith("--dir=", StringComparison.OrdinalIgnoreCase))
                {
                    customDir = arg.Substring("--dir=".Length).Trim('"');
                }
                else if (arg.StartsWith("/D=", StringComparison.OrdinalIgnoreCase))
                {
                    customDir = arg.Substring("/D=".Length).Trim('"');
                }
                else if (arg.StartsWith("--preview-all=", StringComparison.OrdinalIgnoreCase))
                {
                    previewDir = arg.Substring("--preview-all=".Length).Trim('"');
                }
            }

            // Modo silencioso (/S ou --silent)
            if (silent)
            {
                try
                {
                    if (forceUninstall)
                    {
                        string targetDir = customDir ?? InstallEngine.DetectExistingInstallDir();
                        await InstallEngine.UninstallAsync(new UninstallOptions
                        {
                            InstallDir = targetDir,
                            RemoveAppData = false
                        }, null);
                        InstallEngine.ScheduleSelfCleanupIfInsideInstallDir(targetDir);
                    }
                    else
                    {
                        await InstallEngine.InstallAsync(new InstallOptions
                        {
                            InstallDir = customDir ?? InstallEngine.GetDefaultInstallDir(),
                            CreateDesktopShortcut = true,
                            CreateStartMenuShortcut = true
                        }, null, CancellationToken.None);
                    }
                    Shutdown(0);
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine(ex.Message);
                    Shutdown(1);
                }
                return;
            }

            var win = new MainWindow(forceUninstall, customDir);
            MainWindow = win;

            // Modo de captura de previews visuais durante build/QA
            if (!string.IsNullOrWhiteSpace(previewDir))
            {
                try
                {
                    Directory.CreateDirectory(previewDir);
                    win.ShowInTaskbar = false;
                    win.Left = -20000;
                    win.Top = -20000;
                    win.Show();
                    await win.CaptureAllPreviewsAsync(previewDir);
                    Shutdown(0);
                }
                catch (Exception ex)
                {
                    File.WriteAllText(Path.Combine(previewDir, "error.txt"), ex.ToString());
                    Shutdown(1);
                }
                return;
            }

            win.Show();
        }
    }
}
