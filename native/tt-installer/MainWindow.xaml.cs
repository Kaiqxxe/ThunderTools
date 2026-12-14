using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

namespace TTInstaller
{
    public partial class MainWindow : Window
    {
        private readonly bool _isUninstallMode;
        private bool _isUninstallTheme;
        private readonly string _version;
        private bool _isBusy;
        private bool _uninstallCompleted;
        private string _activeInstallDir;
        private CancellationTokenSource _cts;

        public MainWindow(bool isUninstallMode, string initialCustomDir = null)
        {
            InitializeComponent();
            _isUninstallMode = isUninstallMode;
            _version = InstallEngine.GetAppVersion();

            LoadEmbeddedIcon();
            TermsTextBlock.Text = System.Text.RegularExpressions.Regex.Replace(
                InstallEngine.LoadLicenseText(),
                @"^={5,}\r?\n?",
                "",
                System.Text.RegularExpressions.RegexOptions.Multiline);

            _activeInstallDir = !string.IsNullOrWhiteSpace(initialCustomDir)
                ? InstallEngine.NormalizeInstallDir(initialCustomDir)
                : InstallEngine.GetDefaultInstallDir();

            InstallDirInput.Text = _activeInstallDir;
            WelcomePathPreview.Text = $"Destino padrão: {_activeInstallDir}";
            UninstallPathText.Text = _activeInstallDir;
            SidebarVersionText.Text = $"v{_version} • OFICIAL";

            if (_isUninstallMode)
            {
                ConfigureUninstallTheme();
                ShowView(ViewUninstallConfirm);
                UpdateStepper(1);
            }
            else
            {
                Title = $"ThunderTools v{_version} — Instalador Oficial";
                ShowView(ViewWelcome);
                UpdateStepper(1);
            }

            UpdateDiskSpaceInfo();
            WelcomeNextButton.IsEnabled = AcceptTermsCheck.IsChecked == true;
        }

        private void LoadEmbeddedIcon()
        {
            try
            {
                var asm = Assembly.GetExecutingAssembly();
                using (var stream = asm.GetManifestResourceStream("TTInstaller.app-icon.png"))
                {
                    if (stream == null) return;
                    var bmp = new BitmapImage();
                    bmp.BeginInit();
                    bmp.CacheOption = BitmapCacheOption.OnLoad;
                    bmp.StreamSource = stream;
                    bmp.EndInit();
                    bmp.Freeze();
                    BrandIconImage.Source = bmp;
                }
            }
            catch { }
        }

        private void ConfigureUninstallTheme()
        {
            _isUninstallTheme = true;
            Title = $"ThunderTools v{_version} — Desinstalador Oficial";
            SidebarVersionText.Text = "DESINSTALAÇÃO";
            VersionPillDot.Fill = new SolidColorBrush(Color.FromRgb(244, 63, 94));
            VersionPillBorder.Background = new SolidColorBrush(Color.FromArgb(40, 244, 63, 94));
            VersionPillBorder.BorderBrush = new SolidColorBrush(Color.FromArgb(95, 244, 63, 94));
            HeaderBadgeText.Text = "Desinstalação Segura • Windows x64";
            HeaderBadgeText.Foreground = new SolidColorBrush(Color.FromRgb(253, 164, 175));
            HeaderBadgeDot.Fill = new SolidColorBrush(Color.FromRgb(244, 63, 94));
            HeaderBadge.Background = new SolidColorBrush(Color.FromArgb(30, 244, 63, 94));
            HeaderBadge.BorderBrush = new SolidColorBrush(Color.FromArgb(80, 244, 63, 94));

            TopAccentLine.Fill = new LinearGradientBrush(
                Color.FromRgb(100, 116, 139),
                Color.FromRgb(244, 63, 94),
                new Point(0, 0), new Point(1, 0));

            ProgressFill.Background = new LinearGradientBrush(
                Color.FromRgb(225, 29, 72),
                Color.FromRgb(251, 113, 133),
                new Point(0, 0), new Point(1, 0));

            StepTitle1.Text = "Confirmação";
            StepSub1.Text = "Revisar remoção";
            StepTitle2.Text = "Removendo";
            StepSub2.Text = "Arquivos e atalhos";
            StepTitle3.Text = "Concluído";
            StepSub3.Text = "Limpeza finalizada";
            StepRow4.Visibility = Visibility.Collapsed;
        }

        private void ShowView(UIElement target)
        {
            ViewWelcome.Visibility = Visibility.Collapsed;
            ViewCustomize.Visibility = Visibility.Collapsed;
            ViewProgress.Visibility = Visibility.Collapsed;
            ViewFinish.Visibility = Visibility.Collapsed;
            ViewUninstallConfirm.Visibility = Visibility.Collapsed;
            ViewError.Visibility = Visibility.Collapsed;
            target.Visibility = Visibility.Visible;
        }

        private void UpdateStepper(int activeStep)
        {
            var dots = new[] { StepDot1, StepDot2, StepDot3, StepDot4 };
            var nums = new[] { StepNum1, StepNum2, StepNum3, StepNum4 };
            var titles = new[] { StepTitle1, StepTitle2, StepTitle3, StepTitle4 };
            var subs = new[] { StepSub1, StepSub2, StepSub3, StepSub4 };

            var activeBg = _isUninstallTheme
                ? new SolidColorBrush(Color.FromRgb(225, 29, 72))
                : new SolidColorBrush(Color.FromRgb(79, 70, 229));
            var activeBorder = _isUninstallTheme
                ? new SolidColorBrush(Color.FromRgb(253, 164, 175))
                : new SolidColorBrush(Color.FromRgb(129, 140, 248));

            var doneBg = new SolidColorBrush(Color.FromArgb(46, 16, 185, 129));
            var doneBorder = new SolidColorBrush(Color.FromRgb(16, 185, 129));
            var idleBg = new SolidColorBrush(Color.FromRgb(21, 29, 56));
            var idleBorder = new SolidColorBrush(Color.FromRgb(56, 71, 107));

            for (int i = 0; i < 4; i++)
            {
                int stepNo = i + 1;
                if (stepNo < activeStep)
                {
                    dots[i].Background = doneBg;
                    dots[i].BorderBrush = doneBorder;
                    nums[i].Text = "✓";
                    nums[i].Foreground = new SolidColorBrush(Color.FromRgb(110, 231, 183));
                    titles[i].Foreground = new SolidColorBrush(Color.FromRgb(203, 213, 225));
                    titles[i].FontWeight = FontWeights.Medium;
                    subs[i].Foreground = new SolidColorBrush(Color.FromRgb(100, 116, 139));
                }
                else if (stepNo == activeStep)
                {
                    dots[i].Background = activeBg;
                    dots[i].BorderBrush = activeBorder;
                    nums[i].Text = stepNo.ToString();
                    nums[i].Foreground = Brushes.White;
                    titles[i].Foreground = Brushes.White;
                    titles[i].FontWeight = FontWeights.SemiBold;
                    subs[i].Foreground = new SolidColorBrush(Color.FromRgb(165, 180, 252));
                }
                else
                {
                    dots[i].Background = idleBg;
                    dots[i].BorderBrush = idleBorder;
                    nums[i].Text = stepNo.ToString();
                    nums[i].Foreground = new SolidColorBrush(Color.FromRgb(148, 163, 184));
                    titles[i].Foreground = new SolidColorBrush(Color.FromRgb(148, 163, 184));
                    titles[i].FontWeight = FontWeights.Medium;
                    subs[i].Foreground = new SolidColorBrush(Color.FromRgb(100, 116, 139));
                }
            }
        }

        private void UpdateDiskSpaceInfo()
        {
            string raw = InstallDirInput.Text;
            bool valid = InstallEngine.ValidateInstallDir(raw, out string norm, out string err);
            long freeBytes = InstallEngine.GetAvailableFreeSpace(norm ?? raw);
            string driveLabel = "disco";
            try
            {
                string root = Path.GetPathRoot(Path.GetFullPath(norm ?? raw));
                if (!string.IsNullOrWhiteSpace(root)) driveLabel = root.TrimEnd('\\', ':') + ":";
            }
            catch { }

            DiskSpaceText.Text = $"Espaço necessário: ~300 MB  •  Livre em {driveLabel} {InstallEngine.FormatSize(freeBytes)}";

            if (!valid && !string.IsNullOrWhiteSpace(err))
            {
                PathErrorText.Text = err;
                PathErrorBanner.Visibility = Visibility.Visible;
                CustomizeInstallButton.IsEnabled = false;
            }
            else
            {
                PathErrorBanner.Visibility = Visibility.Collapsed;
                CustomizeInstallButton.IsEnabled = AcceptTermsCheck.IsChecked == true;
                if (!string.IsNullOrWhiteSpace(norm))
                {
                    WelcomePathPreview.Text = $"Destino: {norm}";
                }
            }
        }

        private void SetProgressVisual(int percent, string stage, string detail)
        {
            int clamped = Math.Max(0, Math.Min(100, percent));
            ProgressPercentText.Text = $"{clamped}%";
            if (!string.IsNullOrEmpty(stage)) ProgressStageText.Text = stage;
            if (!string.IsNullOrEmpty(detail)) ProgressDetailText.Text = detail;

            double trackWidth = ProgressTrack.ActualWidth > 0 ? ProgressTrack.ActualWidth : 440;
            ProgressFill.Width = Math.Max(10, trackWidth * (clamped / 100.0));
        }

        // ── Eventos de janela e navegação ────────────────────────────────────────

        private void DragArea_MouseLeftButtonDown(object sender, MouseButtonEventArgs e)
        {
            if (e.ButtonState == MouseButtonState.Pressed)
            {
                try { DragMove(); } catch { }
            }
        }

        private void Minimize_Click(object sender, RoutedEventArgs e)
        {
            WindowState = WindowState.Minimized;
        }

        private void Close_Click(object sender, RoutedEventArgs e)
        {
            if (_isBusy)
            {
                var res = MessageBox.Show(
                    this,
                    "A operação ainda está em andamento. Deseja realmente cancelar e sair?",
                    "ThunderTools",
                    MessageBoxButton.YesNo,
                    MessageBoxImage.Warning);
                if (res != MessageBoxResult.Yes) return;
                try { _cts?.Cancel(); } catch { }
            }
            Close();
        }

        private void AcceptTermsCheck_Changed(object sender, RoutedEventArgs e)
        {
            bool accepted = AcceptTermsCheck.IsChecked == true;
            if (WelcomeNextButton != null) WelcomeNextButton.IsEnabled = accepted;
            if (CustomizeInstallButton != null)
            {
                UpdateDiskSpaceInfo();
                if (!accepted) CustomizeInstallButton.IsEnabled = false;
            }
        }

        private void OpenTerms_Click(object sender, RoutedEventArgs e)
        {
            TermsOverlay.Visibility = Visibility.Visible;
        }

        private void CloseTerms_Click(object sender, RoutedEventArgs e)
        {
            TermsOverlay.Visibility = Visibility.Collapsed;
        }

        private void AcceptAndCloseTerms_Click(object sender, RoutedEventArgs e)
        {
            AcceptTermsCheck.IsChecked = true;
            TermsOverlay.Visibility = Visibility.Collapsed;
        }

        private void GoToCustomize_Click(object sender, RoutedEventArgs e)
        {
            ShowView(ViewCustomize);
            UpdateStepper(2);
            UpdateDiskSpaceInfo();
            WelcomeNextButton.IsEnabled = AcceptTermsCheck.IsChecked == true;
        }

        private void BackToWelcome_Click(object sender, RoutedEventArgs e)
        {
            ShowView(ViewWelcome);
            UpdateStepper(1);
        }

        private void InstallDirInput_TextChanged(object sender, TextChangedEventArgs e)
        {
            if (DiskSpaceText != null) UpdateDiskSpaceInfo();
        }

        private void BrowseFolder_Click(object sender, RoutedEventArgs e)
        {
            try
            {
                string picked = ShellHelpers.PickFolder(this, "Selecionar pasta de instalação do ThunderTools", InstallDirInput.Text);
                if (!string.IsNullOrWhiteSpace(picked))
                {
                    InstallDirInput.Text = InstallEngine.NormalizeInstallDir(picked);
                }
            }
            catch { }
        }

        private void OpenPortal_Click(object sender, RoutedEventArgs e)
        {
            try
            {
                Process.Start(new ProcessStartInfo(InstallEngine.PortalUrl) { UseShellExecute = true });
            }
            catch { }
        }

        // ── Execução da Instalação ───────────────────────────────────────────────

        private async void StartInstall_Click(object sender, RoutedEventArgs e)
        {
            if (_isBusy) return;

            if (!InstallEngine.ValidateInstallDir(InstallDirInput.Text, out string normDir, out string err))
            {
                ShowView(ViewCustomize);
                UpdateStepper(2);
                UpdateDiskSpaceInfo();
                return;
            }

            _activeInstallDir = normDir;
            InstallDirInput.Text = normDir;

            _isBusy = true;
            CloseWindowButton.IsEnabled = false;
            _cts = new CancellationTokenSource();

            ProgressHeadline.Text = "Instalando o ThunderTools...";
            ProgressFootNote.Text = "Extraindo pacote oficial com verificação de caminho segura. Não feche esta janela.";
            ShowView(ViewProgress);
            UpdateStepper(3);
            SetProgressVisual(4, "Preparando instalação...", _activeInstallDir);

            var options = new InstallOptions
            {
                InstallDir = _activeInstallDir,
                CreateDesktopShortcut = DesktopShortcutCheck.IsChecked == true,
                CreateStartMenuShortcut = StartMenuShortcutCheck.IsChecked == true
            };

            var progress = new Progress<InstallProgress>(p =>
            {
                SetProgressVisual(p.Percent, p.Stage, p.Detail);
            });

            try
            {
                await InstallEngine.InstallAsync(options, progress, _cts.Token);

                SummaryVersionText.Text = $"v{_version} (Windows x64)";
                SummaryPathText.Text = options.InstallDir;
                if (options.CreateDesktopShortcut && options.CreateStartMenuShortcut)
                    SummaryShortcutsText.Text = "Área de Trabalho e Menu Iniciar";
                else if (options.CreateDesktopShortcut)
                    SummaryShortcutsText.Text = "Área de Trabalho";
                else if (options.CreateStartMenuShortcut)
                    SummaryShortcutsText.Text = "Menu Iniciar";
                else
                    SummaryShortcutsText.Text = "Nenhum atalho criado";

                FinishHeadline.Text = "ThunderTools instalado com sucesso!";
                FinishSubtitle.Text = "Tudo configurado e pronto. Você já pode iniciar o aplicativo agora ou usar os atalhos oficiais criados no Windows.";
                FinishSummaryCard.Visibility = Visibility.Visible;
                LaunchAfterFinishCheck.Visibility = Visibility.Visible;

                ShowView(ViewFinish);
                UpdateStepper(5); // Marca todas as 4 etapas como concluídas
            }
            catch (OperationCanceledException)
            {
                ShowView(ViewWelcome);
                UpdateStepper(1);
            }
            catch (Exception ex)
            {
                ErrorDetailText.Text = ex.Message;
                ShowView(ViewError);
            }
            finally
            {
                _isBusy = false;
                CloseWindowButton.IsEnabled = true;
            }
        }

        // ── Execução da Desinstalação ────────────────────────────────────────────

        private async void StartUninstall_Click(object sender, RoutedEventArgs e)
        {
            if (_isBusy) return;

            _isBusy = true;
            CloseWindowButton.IsEnabled = false;

            ProgressHeadline.Text = "Desinstalando o ThunderTools...";
            ProgressFootNote.Text = "Removendo arquivos do programa e atalhos oficiais. Seus dados pessoais permanecerão intactos.";
            ShowView(ViewProgress);
            UpdateStepper(2);
            SetProgressVisual(10, "Iniciando remoção...", _activeInstallDir);

            var options = new UninstallOptions
            {
                InstallDir = _activeInstallDir,
                RemoveAppData = RemoveAppDataCheck.IsChecked == true
            };

            var progress = new Progress<InstallProgress>(p =>
            {
                SetProgressVisual(p.Percent, p.Stage, p.Detail);
            });

            try
            {
                await InstallEngine.UninstallAsync(options, progress);
                _uninstallCompleted = true;

                FinishHeadline.Text = "ThunderTools removido com sucesso!";
                FinishSubtitle.Text = "Os arquivos do aplicativo, atalhos e registros em Aplicativos Instalados foram removidos com segurança.";
                FinishSummaryCard.Visibility = Visibility.Collapsed;
                LaunchAfterFinishCheck.Visibility = Visibility.Collapsed;

                ShowView(ViewFinish);
                UpdateStepper(4);
            }
            catch (Exception ex)
            {
                ErrorDetailText.Text = ex.Message;
                ShowView(ViewError);
            }
            finally
            {
                _isBusy = false;
                CloseWindowButton.IsEnabled = true;
            }
        }

        private void RetryFromError_Click(object sender, RoutedEventArgs e)
        {
            if (_isUninstallMode)
            {
                ShowView(ViewUninstallConfirm);
                UpdateStepper(1);
            }
            else
            {
                ShowView(ViewCustomize);
                UpdateStepper(2);
                UpdateDiskSpaceInfo();
            }
        }

        private void Finish_Click(object sender, RoutedEventArgs e)
        {
            if (_isUninstallMode && _uninstallCompleted)
            {
                InstallEngine.ScheduleSelfCleanupIfInsideInstallDir(_activeInstallDir);
            }
            else if (!_isUninstallMode && LaunchAfterFinishCheck.IsChecked == true)
            {
                if (!InstallEngine.LaunchInstalledApp(_activeInstallDir, out string launchErr))
                {
                    MessageBox.Show(
                        this,
                        $"A instalação foi concluída, mas não foi possível iniciar o ThunderTools automaticamente.\n\n{launchErr}",
                        "ThunderTools",
                        MessageBoxButton.OK,
                        MessageBoxImage.Warning);
                }
            }
            Close();
        }

        // ── Captura de Previews Visuais (--preview-all=<dir>) ────────────────────

        public async Task CaptureAllPreviewsAsync(string outDir)
        {
            async Task Snap(string filename)
            {
                UpdateLayout();
                await Dispatcher.InvokeAsync(() => { }, DispatcherPriority.Render);
                await Task.Delay(80);
                var rtb = new RenderTargetBitmap((int)Width, (int)Height, 96, 96, PixelFormats.Pbgra32);
                rtb.Render(this);
                var enc = new PngBitmapEncoder();
                enc.Frames.Add(BitmapFrame.Create(rtb));
                using (var fs = File.Create(Path.Combine(outDir, filename)))
                {
                    enc.Save(fs);
                }
            }

            // 1. Boas-vindas
            TermsOverlay.Visibility = Visibility.Collapsed;
            ShowView(ViewWelcome);
            UpdateStepper(1);
            await Snap("01_welcome.png");

            // 2. Modal de Termos
            TermsOverlay.Visibility = Visibility.Visible;
            await Snap("02_terms.png");
            TermsOverlay.Visibility = Visibility.Collapsed;

            // 3. Personalizar
            ShowView(ViewCustomize);
            UpdateStepper(2);
            UpdateDiskSpaceInfo();
            await Snap("03_customize.png");

            // 4. Instalando (em 68%)
            ProgressHeadline.Text = "Instalando o ThunderTools...";
            ShowView(ViewProgress);
            UpdateStepper(3);
            SetProgressVisual(68, "Extraindo arquivos (62 de 91)...", "resources/app.asar");
            await Snap("04_installing.png");

            // 5. Concluído
            SummaryVersionText.Text = $"v{_version} (Windows x64)";
            SummaryPathText.Text = @"C:\Program Files\ThunderTools";
            SummaryShortcutsText.Text = "Área de Trabalho e Menu Iniciar";
            FinishHeadline.Text = "ThunderTools instalado com sucesso!";
            FinishSummaryCard.Visibility = Visibility.Visible;
            LaunchAfterFinishCheck.Visibility = Visibility.Visible;
            ShowView(ViewFinish);
            UpdateStepper(5);
            await Snap("05_finish.png");

            // 6. Modo Desinstalador
            ConfigureUninstallTheme();
            UninstallPathText.Text = @"C:\Program Files\ThunderTools";
            ShowView(ViewUninstallConfirm);
            UpdateStepper(1);
            await Snap("06_uninstall.png");
        }
    }
}
