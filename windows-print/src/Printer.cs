using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

namespace ZapCakesPrint
{
    /// <summary>Configuração do driver: impressora de rede (IP/porta) ou USB. Fica em %APPDATA%\ZapCakes Print.</summary>
    class Config
    {
        public string Mode = "net"; // net | usb
        public string Host = "";
        public int Port = 9100;
        public string UsbPath = "";
        public string UsbName = "";

        public bool Configured
        {
            get { return Mode == "usb" ? UsbPath.Length > 0 : Host.Length > 0; }
        }

        public string Describe()
        {
            return Mode == "usb" ? "USB · " + (UsbName.Length > 0 ? UsbName : "impressora USB") : Host + ":" + Port;
        }

        internal static string Dir
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "ZapCakes Print"); }
        }

        static string FilePath
        {
            get { return Path.Combine(Dir, "config.ini"); }
        }

        public static Config Load()
        {
            Config c = new Config();
            try
            {
                if (!File.Exists(FilePath)) return c;
                foreach (string line in File.ReadAllLines(FilePath, Encoding.UTF8))
                {
                    int i = line.IndexOf('=');
                    if (i <= 0) continue;
                    string k = line.Substring(0, i).Trim();
                    string v = line.Substring(i + 1).Trim();
                    if (k == "mode") c.Mode = v == "usb" ? "usb" : "net";
                    else if (k == "host") c.Host = v;
                    else if (k == "port") { int p; if (int.TryParse(v, out p) && p > 0 && p < 65536) c.Port = p; }
                    else if (k == "usbPath") c.UsbPath = v;
                    else if (k == "usbName") c.UsbName = v;
                }
            }
            catch (Exception) { /* configuração ilegível: começa vazia */ }
            return c;
        }

        public void Save()
        {
            Directory.CreateDirectory(Dir);
            File.WriteAllLines(FilePath, new string[] {
                "mode=" + Mode, "host=" + Host, "port=" + Port, "usbPath=" + UsbPath, "usbName=" + UsbName,
            }, Encoding.UTF8);
        }
    }

    /// <summary>Link "zapcakesprint:" registrado no Windows (por usuário, sem precisar de administrador).</summary>
    static class Protocol
    {
        public const string Scheme = "zapcakesprint";

        public static void Register()
        {
            // Sempre a cópia instalada (o arquivo baixado pode ser apagado depois)
            string exe = File.Exists(Installer.InstalledExe) ? Installer.InstalledExe : System.Windows.Forms.Application.ExecutablePath;
            using (RegistryKey k = Registry.CurrentUser.CreateSubKey(@"Software\Classes\" + Scheme))
            {
                k.SetValue("", "URL:ZapCakes Print");
                k.SetValue("URL Protocol", "");
                using (RegistryKey icon = k.CreateSubKey("DefaultIcon")) icon.SetValue("", "\"" + exe + "\",0");
                using (RegistryKey cmd = k.CreateSubKey(@"shell\open\command")) cmd.SetValue("", "\"" + exe + "\" \"%1\"");
            }
        }
    }

    /// <summary>Envio ESC/POS para a impressora (rede na porta 9100 ou USB direto), busca na rede e cupom de teste.</summary>
    static class Printer
    {
        // ------------------------------------------------------------------ link do PDV

        /// <summary>"zapcakesprint:base64,AAAA" ou "zapcakesprint:deflate,AAAA" (cupom compactado, para caber no link) → bytes.
        /// Tolera texto codificado (%2B), "+" virando espaço e "/" no fim.
        /// Cupom maior que EscPosGuard.MaxBytes (já descompactado): devolve null com tooBig = true.</summary>
        public static byte[] DecodeLink(string url, out bool tooBig)
        {
            tooBig = false;
            if (url == null) return null;
            bool packed = false;
            int i = url.IndexOf("deflate,", StringComparison.OrdinalIgnoreCase);
            if (i >= 0) { packed = true; i += 8; }
            else
            {
                i = url.IndexOf("base64,", StringComparison.OrdinalIgnoreCase);
                if (i < 0) return null;
                i += 7;
            }
            string b64 = url.Substring(i);
            if (b64.IndexOf('%') >= 0) b64 = Uri.UnescapeDataString(b64);
            b64 = b64.Replace(' ', '+').Trim().TrimEnd('/');
            if (packed) b64 = b64.Replace('-', '+').Replace('_', '/'); // o compactado vem em base64url (sem "/", que o Windows pode juntar no fim)
            // Texto maior que o teto já em base64: nem decodifica
            if (b64.Length > (EscPosGuard.MaxBytes / 3 + 1) * 4) { tooBig = true; return null; }
            while (b64.Length % 4 != 0) b64 += "=";
            byte[] raw;
            try { raw = Convert.FromBase64String(b64); }
            catch (FormatException) { return null; }
            if (!packed)
            {
                if (raw.Length > EscPosGuard.MaxBytes) { tooBig = true; return null; }
                return raw;
            }
            try
            {
                // Descompacta em blocos e para ao passar do teto (um link pequeno pode virar gigabytes)
                using (MemoryStream input = new MemoryStream(raw))
                using (System.IO.Compression.DeflateStream z = new System.IO.Compression.DeflateStream(input, System.IO.Compression.CompressionMode.Decompress))
                using (MemoryStream output = new MemoryStream())
                {
                    byte[] block = new byte[16384];
                    int n;
                    while ((n = z.Read(block, 0, block.Length)) > 0)
                    {
                        if (output.Length + n > EscPosGuard.MaxBytes) { tooBig = true; return null; }
                        output.Write(block, 0, n);
                    }
                    return output.ToArray();
                }
            }
            catch (InvalidDataException) { return null; }
        }

        // ------------------------------------------------------------------ envio

        public static void Send(Config c, byte[] data)
        {
            if (c.Mode == "usb") SendUsb(c.UsbPath, data);
            else SendTcp(c.Host, c.Port, data);
        }

        public static void SendTcp(string host, int port, byte[] data)
        {
            Exception last = null;
            for (int attempt = 0; attempt < 2; attempt++)
            {
                try
                {
                    using (TcpClient client = Connect(host, port, 4000))
                    using (NetworkStream s = client.GetStream())
                    {
                        s.WriteTimeout = 4000;
                        s.Write(data, 0, data.Length);
                        s.Flush();
                        return;
                    }
                }
                catch (Exception e)
                {
                    last = e;
                    Thread.Sleep(400);
                }
            }
            throw last;
        }

        static TcpClient Connect(string host, int port, int timeoutMs)
        {
            TcpClient client = new TcpClient();
            IAsyncResult ar = client.BeginConnect(host, port, null, null);
            if (!ar.AsyncWaitHandle.WaitOne(timeoutMs))
            {
                client.Close();
                throw new TimeoutException("a impressora não respondeu");
            }
            client.EndConnect(ar);
            return client;
        }

        public static bool Answers(string host, int port, int timeoutMs)
        {
            try
            {
                using (Connect(host, port, timeoutMs)) return true;
            }
            catch (Exception) { return false; }
        }

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr sec, uint disposition, uint flags, IntPtr template);

        public static void SendUsb(string path, byte[] data)
        {
            SafeFileHandle h = CreateFile(path, 0x40000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero); // GENERIC_WRITE, OPEN_EXISTING
            if (h.IsInvalid) throw new IOException("impressora USB não encontrada (ligada e no cabo?)");
            using (FileStream fs = new FileStream(h, FileAccess.Write))
            {
                fs.Write(data, 0, data.Length);
                fs.Flush();
            }
        }

        public static string Reason(Exception e)
        {
            string m = e.Message ?? "";
            if (e is TimeoutException || m.Contains("tempo") || m.Contains("timed out")) return "a impressora não respondeu (está ligada e na mesma rede?)";
            SocketException se = e as SocketException;
            if (se != null)
            {
                if (se.SocketErrorCode == SocketError.ConnectionRefused) return "conexão recusada (confira o IP e a porta)";
                if (se.SocketErrorCode == SocketError.HostUnreachable || se.SocketErrorCode == SocketError.NetworkUnreachable) return "impressora fora da rede deste computador";
            }
            return m;
        }

        // ------------------------------------------------------------------ busca na rede

        /// <summary>Faixas "192.168.0." das redes ativas do computador (Wi-Fi e cabo).</summary>
        public static List<string> LocalBases()
        {
            List<string> bases = new List<string>();
            foreach (NetworkInterface ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up) continue;
                if (ni.NetworkInterfaceType != NetworkInterfaceType.Ethernet && ni.NetworkInterfaceType != NetworkInterfaceType.Wireless80211) continue;
                string desc = (ni.Description + " " + ni.Name).ToLowerInvariant();
                if (desc.Contains("virtual") || desc.Contains("hyper-v") || desc.Contains("vmware") || desc.Contains("wsl") || desc.Contains("bluetooth")) continue;
                foreach (UnicastIPAddressInformation a in ni.GetIPProperties().UnicastAddresses)
                {
                    if (a.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                    string ip = a.Address.ToString();
                    if (ip.StartsWith("169.254.") || ip.StartsWith("127.")) continue;
                    string b = ip.Substring(0, ip.LastIndexOf('.') + 1);
                    if (!bases.Contains(b)) bases.Add(b);
                }
            }
            return bases;
        }

        /// <summary>Procura impressoras com a porta 9100 aberta nas redes do computador.</summary>
        public static List<string> Scan()
        {
            List<string> found = new List<string>();
            object lk = new object();
            List<string> targets = new List<string>();
            foreach (string b in LocalBases()) for (int i = 1; i <= 254; i++) targets.Add(b + i);
            ParallelOptions opt = new ParallelOptions();
            opt.MaxDegreeOfParallelism = 64;
            Parallel.ForEach(targets, opt, ip =>
            {
                if (Answers(ip, 9100, 1500)) lock (lk) found.Add(ip);
            });
            found.Sort((x, y) => LastOctet(x).CompareTo(LastOctet(y)));
            return found;
        }

        static int LastOctet(string ip)
        {
            int n;
            int.TryParse(ip.Substring(ip.LastIndexOf('.') + 1), out n);
            return n;
        }

        // ------------------------------------------------------------------ impressoras USB

        public class UsbPrinter
        {
            public string Path;
            public string Name;
            public override string ToString() { return Name; }
        }

        /// <summary>Impressoras USB ligadas agora (interface de impressora USB do Windows, sem fila de impressão).</summary>
        public static List<UsbPrinter> UsbPrinters()
        {
            List<UsbPrinter> list = new List<UsbPrinter>();
            const string guid = "{28d78fad-5a12-11d1-ae5b-0000f803a8c2}";
            using (RegistryKey root = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\DeviceClasses\" + guid))
            {
                if (root == null) return list;
                foreach (string sub in root.GetSubKeyNames())
                {
                    using (RegistryKey k = root.OpenSubKey(sub))
                    using (RegistryKey ctl = k == null ? null : k.OpenSubKey(@"#\Control"))
                    {
                        object linked = ctl == null ? null : ctl.GetValue("Linked");
                        if (!(linked is int) || (int)linked != 1) continue; // não está ligada agora
                        string instance = k.GetValue("DeviceInstance") as string;
                        string name = FriendlyName(instance);
                        UsbPrinter p = new UsbPrinter();
                        p.Path = sub.StartsWith("##?#") ? @"\\?\" + sub.Substring(4) : sub;
                        p.Name = name.Length > 0 ? name : "Impressora USB";
                        list.Add(p);
                    }
                }
            }
            return list;
        }

        static string FriendlyName(string instance)
        {
            if (string.IsNullOrEmpty(instance)) return "";
            try
            {
                using (RegistryKey k = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Enum\" + instance))
                {
                    if (k == null) return "";
                    string n = (k.GetValue("FriendlyName") ?? k.GetValue("DeviceDesc") ?? "").ToString();
                    int semi = n.LastIndexOf(';'); // "@usbprint.inf,...;Nome"
                    return (semi >= 0 ? n.Substring(semi + 1) : n).Trim();
                }
            }
            catch (Exception) { return ""; }
        }

        // ------------------------------------------------------------------ cupom de teste

        public static byte[] TestReceipt(string where)
        {
            Encoding cp860 = Encoding.GetEncoding(860); // tabela de caracteres em português
            MemoryStream b = new MemoryStream();
            Action<byte[]> cmd = x => b.Write(x, 0, x.Length);
            Action<string> text = s => { byte[] t = cp860.GetBytes(s); b.Write(t, 0, t.Length); };
            cmd(new byte[] { 0x1b, 0x40, 0x1b, 0x74, 3 });
            cmd(new byte[] { 0x1b, 0x61, 1, 0x1b, 0x45, 1, 0x1d, 0x21, 0x11 });
            text("ZapCakes Print\n");
            cmd(new byte[] { 0x1b, 0x45, 0, 0x1d, 0x21, 0 });
            text("Teste de impressão (Windows)\n");
            text(DateTime.Now.ToString("dd/MM/yyyy HH:mm:ss") + "\n");
            text(new string('-', 48) + "\n");
            cmd(new byte[] { 0x1b, 0x61, 0 });
            text("Impressora: " + where + "\n");
            text("Acentos: ÁÉÍÓÚ ÂÊÔ ÃÕ Ç áéíóú âêô ãõ ç\n");
            text(new string('-', 48) + "\n");
            cmd(new byte[] { 0x1b, 0x61, 1 });
            text("Pronta para imprimir os cupons do PDV.\n");
            cmd(new byte[] { 0x1b, 0x64, 5, 0x1d, 0x56, 66, 0 });
            return b.ToArray();
        }
    }
}
