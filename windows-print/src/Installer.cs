using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

namespace ZapCakesPrint
{
    /// <summary>
    /// Instalação por usuário, sem administrador: copia o driver para %LOCALAPPDATA%\Programs\ZapCakes Print,
    /// cria o atalho no Menu Iniciar e registra o link "zapcakesprint:" apontando para essa cópia.
    /// Assim o cliente pode apagar o arquivo baixado.
    /// </summary>
    static class Installer
    {
        public static string InstallDir
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\ZapCakes Print"); }
        }

        public static string InstalledExe
        {
            get { return Path.Combine(InstallDir, "ZapCakesPrint.exe"); }
        }

        /// <summary>Se este não é o executável instalado, instala/atualiza, abre a cópia instalada e devolve true.</summary>
        public static bool InstallIfNeeded(string[] args)
        {
            string current = Path.GetFullPath(Application.ExecutablePath);
            if (string.Equals(current, Path.GetFullPath(InstalledExe), StringComparison.OrdinalIgnoreCase)) return false;
            try
            {
                Directory.CreateDirectory(InstallDir);
                File.Copy(current, InstalledExe, true);
                CreateShortcut();
                string a = args.Length > 0 ? "\"" + args[0] + "\"" : "";
                Process.Start(new ProcessStartInfo(InstalledExe, a) { UseShellExecute = false });
                return true;
            }
            catch (Exception)
            {
                // Sem conseguir instalar (ex.: a cópia instalada está aberta): segue rodando daqui mesmo
                return false;
            }
        }

        static void CreateShortcut()
        {
            string menu = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "ZapCakes Print.lnk");
            Type t = Type.GetTypeFromProgID("WScript.Shell");
            if (t == null) return;
            dynamic shell = Activator.CreateInstance(t);
            dynamic lnk = shell.CreateShortcut(menu);
            lnk.TargetPath = InstalledExe;
            lnk.WorkingDirectory = InstallDir;
            lnk.Description = "Driver de impressão do PDV ZapCakes";
            lnk.IconLocation = InstalledExe + ",0";
            lnk.Save();
        }
    }
}
