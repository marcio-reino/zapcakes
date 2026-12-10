using System;
using System.Drawing;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("ZapCakes Print")]
[assembly: AssemblyProduct("ZapCakes Print")]
[assembly: AssemblyDescription("Driver de impressão do PDV ZapCakes")]
[assembly: AssemblyCompany("ZapCakes")]
[assembly: AssemblyVersion("1.2.0.0")]
[assembly: AssemblyFileVersion("1.2.0.0")]

namespace ZapCakesPrint
{
    /// <summary>
    /// Driver de impressão do PDV ZapCakes para Windows.
    /// Sem argumentos: abre a configuração. Com "zapcakesprint:base64,...": imprime o cupom e fecha.
    /// O PDV (Chrome) abre esse link; na primeira vez o Chrome pergunta se pode abrir o ZapCakes Print.
    /// </summary>
    static class Program
    {
        public const string Version = "1.2.0";

        [STAThread]
        static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            // Primeira vez (ou versão nova baixada): instala na pasta do usuário e abre de lá
            if (Installer.InstallIfNeeded(args)) return 0;
            try { Protocol.Register(); } catch (Exception) { /* sem registro: o PDV não chama, mas a configuração abre */ }

            if (args.Length > 0 && args[0].StartsWith(Protocol.Scheme + ":", StringComparison.OrdinalIgnoreCase))
                return PrintFromLink(args[0]);

            Application.Run(new SettingsForm());
            return 0;
        }

        static int PrintFromLink(string url)
        {
            // Qualquer site pode abrir o link: limite de trabalhos por minuto, teto de tamanho e só os comandos do PDV
            if (!EscPosGuard.TakeSlot())
            {
                Notify.Show(EscPosGuard.TooMany, true);
                return 3;
            }
            bool tooBig;
            byte[] data = Printer.DecodeLink(url, out tooBig);
            if (tooBig)
            {
                Notify.Show(EscPosGuard.TooBig, true);
                return 3;
            }
            if (data == null || data.Length == 0)
            {
                Notify.Show("Cupom vazio ou inválido", true);
                return 1;
            }
            if (!EscPosGuard.Allowed(data))
            {
                Notify.Show(EscPosGuard.Refused, true);
                return 3;
            }
            Config c = Config.Load();
            if (!c.Configured)
            {
                MessageBox.Show("Escolha a impressora no ZapCakes Print antes de imprimir.", "ZapCakes Print", MessageBoxButtons.OK, MessageBoxIcon.Information);
                Application.Run(new SettingsForm());
                return 1;
            }
            try
            {
                Printer.Send(c, data);
                Notify.Show("Cupom impresso", false);
                return 0;
            }
            catch (Exception e)
            {
                Notify.Show("Não foi possível imprimir em " + c.Describe() + ": " + Printer.Reason(e), true);
                return 2;
            }
        }
    }

    /// <summary>Aviso rápido no canto da tela (notificação do Windows) e fecha.</summary>
    static class Notify
    {
        public static void Show(string text, bool error)
        {
            using (NotifyIcon icon = new NotifyIcon())
            {
                icon.Icon = AppIcon.Get();
                icon.Text = "ZapCakes Print";
                icon.Visible = true;
                icon.BalloonTipTitle = "ZapCakes Print";
                icon.BalloonTipText = text;
                icon.BalloonTipIcon = error ? ToolTipIcon.Error : ToolTipIcon.Info;
                icon.ShowBalloonTip(error ? 8000 : 3000);
                Timer t = new Timer();
                t.Interval = error ? 8000 : 3500;
                t.Tick += (s, e) => { t.Stop(); Application.ExitThread(); };
                t.Start();
                Application.Run();
                icon.Visible = false;
            }
        }
    }

    static class AppIcon
    {
        static Icon cached;

        public static Icon Get()
        {
            if (cached == null)
            {
                try { cached = Icon.ExtractAssociatedIcon(Application.ExecutablePath); }
                catch (Exception) { cached = SystemIcons.Application; }
            }
            return cached;
        }
    }
}
