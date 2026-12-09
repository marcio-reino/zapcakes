using System;
using System.Collections.Generic;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace ZapCakesPrint
{
    /// <summary>Configuração do ZapCakes Print: impressora atual (com status), procurar na rede, USB e teste.</summary>
    class SettingsForm : Form
    {
        static readonly Color Green = Color.FromArgb(22, 163, 74);
        static readonly Color GreenDark = Color.FromArgb(21, 128, 61);
        static readonly Color GreenSoft = Color.FromArgb(220, 252, 231);
        static readonly Color Ink = Color.FromArgb(17, 24, 39);
        static readonly Color Muted = Color.FromArgb(107, 114, 128);
        static readonly Color PageBg = Color.FromArgb(243, 244, 246);
        static readonly Color Red = Color.FromArgb(220, 38, 38);
        static readonly Color Line = Color.FromArgb(229, 231, 235);

        Config config;
        Label dot, nameLabel, statusLabel, message;
        RadioButton netRadio, usbRadio;
        TextBox hostBox, portBox;
        ComboBox usbBox;
        ListBox foundList;
        Button testButton, scanButton, saveButton;
        Panel netPanel, usbPanel;

        public SettingsForm()
        {
            config = Config.Load();
            Text = "ZapCakes Print";
            Icon = AppIcon.Get();
            Font = new Font("Segoe UI", 10f);
            AutoScaleMode = AutoScaleMode.Font;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(480, 660);
            BackColor = PageBg;

            // ---- cabeçalho verde
            Panel header = new Panel { Dock = DockStyle.Top, Height = 86, BackColor = Green };
            header.Controls.Add(new Label { Text = "ZapCakes Print", ForeColor = Color.White, Font = new Font("Segoe UI", 18f, FontStyle.Bold), AutoSize = true, Location = new Point(22, 12) });
            header.Controls.Add(new Label { Text = "Driver de impressão do PDV · v" + Program.Version, ForeColor = GreenSoft, AutoSize = true, Location = new Point(25, 52) });
            Controls.Add(header);

            // ---- impressora atual
            Panel current = Card(new Rectangle(16, 102, 448, 214));
            current.Controls.Add(new Label { Text = "IMPRESSORA", ForeColor = Muted, Font = new Font("Segoe UI", 8.5f, FontStyle.Bold), AutoSize = true, Location = new Point(16, 14) });
            dot = new Label { Text = "●", ForeColor = Line, Font = new Font("Segoe UI", 14f), AutoSize = true, Location = new Point(14, 36) };
            nameLabel = new Label { ForeColor = Ink, Font = new Font("Segoe UI", 15f, FontStyle.Bold), AutoSize = true, Location = new Point(38, 36) };
            statusLabel = new Label { ForeColor = Muted, AutoSize = false, Size = new Size(416, 22), Location = new Point(16, 72) };
            testButton = Primary("Imprimir teste", new Rectangle(16, 102, 202, 42));
            testButton.Click += (s, e) => Test();
            scanButton = Secondary("Procurar na rede", new Rectangle(230, 102, 202, 42));
            scanButton.Click += (s, e) => Scan();
            message = new Label { ForeColor = Muted, AutoSize = false, Size = new Size(416, 40), Location = new Point(16, 152) };
            current.Controls.AddRange(new Control[] { dot, nameLabel, statusLabel, testButton, scanButton, message });
            Controls.Add(current);

            foundList = new ListBox { Location = new Point(16, 322), Size = new Size(448, 84), Visible = false, Font = new Font("Segoe UI", 11f), BorderStyle = BorderStyle.FixedSingle };
            foundList.Click += (s, e) => UseFound();
            Controls.Add(foundList);

            // ---- ajuste
            Panel adjust = Card(new Rectangle(16, 412, 448, 232));
            adjust.Controls.Add(new Label { Text = "Ajuste manual", ForeColor = Ink, Font = new Font("Segoe UI", 12f, FontStyle.Bold), AutoSize = true, Location = new Point(16, 12) });
            netRadio = new RadioButton { Text = "Rede (Wi-Fi ou cabo)", AutoSize = true, Location = new Point(18, 44), Checked = config.Mode != "usb" };
            usbRadio = new RadioButton { Text = "USB", AutoSize = true, Location = new Point(220, 44), Checked = config.Mode == "usb" };
            netRadio.CheckedChanged += (s, e) => ShowMode();
            adjust.Controls.AddRange(new Control[] { netRadio, usbRadio });

            netPanel = new Panel { Location = new Point(16, 74), Size = new Size(416, 96) };
            netPanel.Controls.Add(new Label { Text = "IP da impressora", ForeColor = Ink, AutoSize = true, Location = new Point(0, 2) });
            hostBox = new TextBox { Location = new Point(0, 26), Size = new Size(280, 30), Font = new Font("Segoe UI", 12f), Text = config.Host };
            netPanel.Controls.Add(new Label { Text = "Porta", ForeColor = Ink, AutoSize = true, Location = new Point(296, 2) });
            portBox = new TextBox { Location = new Point(296, 26), Size = new Size(120, 30), Font = new Font("Segoe UI", 12f), Text = config.Port.ToString() };
            netPanel.Controls.AddRange(new Control[] { hostBox, portBox });

            usbPanel = new Panel { Location = new Point(16, 74), Size = new Size(416, 96) };
            usbPanel.Controls.Add(new Label { Text = "Impressora no cabo USB", ForeColor = Ink, AutoSize = true, Location = new Point(0, 2) });
            usbBox = new ComboBox { Location = new Point(0, 26), Size = new Size(300, 30), DropDownStyle = ComboBoxStyle.DropDownList, Font = new Font("Segoe UI", 11f) };
            Button refreshUsb = Secondary("Atualizar", new Rectangle(310, 24, 106, 34));
            refreshUsb.Click += (s, e) => LoadUsb();
            usbPanel.Controls.AddRange(new Control[] { usbBox, refreshUsb });
            adjust.Controls.AddRange(new Control[] { netPanel, usbPanel });

            saveButton = Secondary("Salvar", new Rectangle(16, 176, 416, 42));
            saveButton.Click += (s, e) => { if (Save()) RefreshStatus(); };
            adjust.Controls.Add(saveButton);
            Controls.Add(adjust);

            LoadUsb();
            ShowMode();
            Shown += (s, e) => RefreshStatus();
        }

        // ------------------------------------------------------------------ componentes

        Panel Card(Rectangle r)
        {
            Panel p = new Panel { Bounds = r, BackColor = Color.White };
            p.Paint += (s, e) => { using (Pen pen = new Pen(Line)) e.Graphics.DrawRectangle(pen, 0, 0, p.Width - 1, p.Height - 1); };
            return p;
        }

        Button Primary(string text, Rectangle r)
        {
            Button b = Secondary(text, r);
            b.BackColor = Green;
            b.ForeColor = Color.White;
            b.FlatAppearance.MouseOverBackColor = GreenDark;
            return b;
        }

        Button Secondary(string text, Rectangle r)
        {
            Button b = new Button { Text = text, Bounds = r, FlatStyle = FlatStyle.Flat, BackColor = PageBg, ForeColor = Ink, Cursor = Cursors.Hand, Font = new Font("Segoe UI", 10.5f, FontStyle.Bold) };
            b.FlatAppearance.BorderSize = 0;
            b.FlatAppearance.MouseOverBackColor = Line;
            return b;
        }

        void Say(string text, Color color)
        {
            message.ForeColor = color;
            message.Text = text;
        }

        // ------------------------------------------------------------------ ações

        void ShowMode()
        {
            netPanel.Visible = netRadio.Checked;
            usbPanel.Visible = !netRadio.Checked;
            scanButton.Enabled = netRadio.Checked;
        }

        void LoadUsb()
        {
            usbBox.Items.Clear();
            foreach (Printer.UsbPrinter p in Printer.UsbPrinters()) usbBox.Items.Add(p);
            foreach (object o in usbBox.Items)
                if (((Printer.UsbPrinter)o).Path == config.UsbPath) usbBox.SelectedItem = o;
            if (usbBox.SelectedIndex < 0 && usbBox.Items.Count > 0) usbBox.SelectedIndex = 0;
            if (usbBox.Items.Count == 0) usbBox.Items.Add(new Printer.UsbPrinter { Path = "", Name = "Nenhuma impressora USB ligada" });
        }

        bool Save()
        {
            if (netRadio.Checked)
            {
                string host = hostBox.Text.Trim();
                int port;
                if (host.Length == 0) { Say("Informe o IP da impressora.", Red); return false; }
                if (!int.TryParse(portBox.Text.Trim(), out port) || port < 1 || port > 65535) { Say("Porta inválida.", Red); return false; }
                config.Mode = "net";
                config.Host = host;
                config.Port = port;
            }
            else
            {
                Printer.UsbPrinter p = usbBox.SelectedItem as Printer.UsbPrinter;
                if (p == null || p.Path.Length == 0) { Say("Ligue a impressora no cabo USB e toque em Atualizar.", Red); return false; }
                config.Mode = "usb";
                config.UsbPath = p.Path;
                config.UsbName = p.Name;
            }
            config.Save();
            Say("Impressora salva.", GreenDark);
            return true;
        }

        void RefreshStatus()
        {
            if (!config.Configured)
            {
                nameLabel.Text = "Nenhuma impressora";
                statusLabel.Text = "Toque em Procurar na rede ou faça o ajuste manual.";
                dot.ForeColor = Line;
                return;
            }
            nameLabel.Text = config.Mode == "usb" ? config.UsbName : config.Host;
            statusLabel.Text = "Conferindo…";
            dot.ForeColor = Line;
            if (config.Mode == "usb")
            {
                bool ok = Printer.UsbPrinters().Exists(p => p.Path == config.UsbPath);
                dot.ForeColor = ok ? Green : Red;
                statusLabel.Text = ok ? "Ligada no USB · pronta para os cupons do PDV" : "Não encontrada no USB · confira o cabo";
                return;
            }
            string host = config.Host;
            int port = config.Port;
            Task.Factory.StartNew(() => Printer.Answers(host, port, 3000)).ContinueWith(t =>
            {
                dot.ForeColor = t.Result ? Green : Red;
                statusLabel.Text = t.Result ? "Online · porta " + port + " · pronta para os cupons do PDV" : "Sem resposta · confira se está ligada e na mesma rede";
            }, TaskScheduler.FromCurrentSynchronizationContext());
        }

        void Test()
        {
            if (!config.Configured) { Say("Escolha a impressora primeiro.", Red); return; }
            Config c = config;
            Say("Imprimindo teste em " + c.Describe() + "…", Muted);
            testButton.Enabled = false;
            Task.Factory.StartNew(() =>
            {
                try { Printer.Send(c, Printer.TestReceipt(c.Describe())); return null; }
                catch (Exception e) { return Printer.Reason(e); }
            }).ContinueWith(t =>
            {
                testButton.Enabled = true;
                if (t.Result == null) Say("Teste enviado. Confira o papel.", GreenDark);
                else Say("Não imprimiu: " + t.Result, Red);
            }, TaskScheduler.FromCurrentSynchronizationContext());
        }

        void Scan()
        {
            List<string> bases = Printer.LocalBases();
            if (bases.Count == 0) { Say("Este computador está sem rede.", Red); return; }
            scanButton.Enabled = false;
            foundList.Visible = false;
            foundList.Items.Clear();
            Say("Procurando impressoras em " + string.Join(", ", bases.ToArray()).Replace(".,", ".x,") + "x…", Muted);
            Task.Factory.StartNew(() => Printer.Scan()).ContinueWith(t =>
            {
                scanButton.Enabled = true;
                if (t.Result.Count == 0) { Say("Nenhuma impressora encontrada. Confira se ela está ligada e na mesma rede.", Red); return; }
                foreach (string ip in t.Result) foundList.Items.Add(ip + "   ·   clique para usar");
                foundList.Visible = true;
                Say(t.Result.Count == 1 ? "1 impressora encontrada:" : t.Result.Count + " impressoras encontradas:", GreenDark);
            }, TaskScheduler.FromCurrentSynchronizationContext());
        }

        void UseFound()
        {
            if (foundList.SelectedItem == null) return;
            string ip = foundList.SelectedItem.ToString().Split(' ')[0];
            netRadio.Checked = true;
            hostBox.Text = ip;
            portBox.Text = "9100";
            if (Save())
            {
                foundList.Visible = false;
                RefreshStatus();
            }
        }
    }
}
