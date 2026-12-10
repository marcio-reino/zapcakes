using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;

namespace ZapCakesPrint
{
    /// <summary>
    /// Confere o cupom que chega por link antes de ir para a impressora. Qualquer site pode abrir um link "zapcakesprint:",
    /// então só passam os comandos que o PDV gera (texto, alinhamento, negrito, tamanho, avanço, corte e imagem).
    /// Abrir a gaveta (ESC p / DLE DC4), gravar configurações na memória da impressora (GS ( E...) e o resto: recusado.
    /// </summary>
    static class EscPosGuard
    {
        public const int MaxBytes = 512 * 1024;           // teto do cupom já decodificado/descompactado
        public const int MaxJobs = 20;                    // trabalhos por link...
        static readonly TimeSpan Window = TimeSpan.FromSeconds(60); // ...a cada 60 segundos

        public const string Refused = "Impressão recusada: o cupom tem comandos que o ZapCakes Print não aceita.";
        public const string TooBig = "Impressão recusada: o cupom é grande demais.";
        public const string TooMany = "Muitas impressões seguidas. Espere um minuto e tente de novo.";

        // ------------------------------------------------------------------ comandos permitidos

        /// <summary>True se o trabalho só tem texto e comandos da lista. Um byte fora da lista recusa o trabalho inteiro.</summary>
        public static bool Allowed(byte[] data)
        {
            if (data == null || data.Length > MaxBytes) return false;
            int n = data.Length;
            int i = 0;
            while (i < n)
            {
                byte b = data[i];
                if (b == 0x0a || b == 0x0d || (b >= 0x20 && b != 0x7f)) { i++; continue; } // texto (ASCII e PC860), LF e CR
                if (b == 0x1b) // ESC
                {
                    if (i + 1 >= n) return false;
                    byte c = data[i + 1];
                    if (c == 0x40) { i += 2; continue; } // ESC @ (inicia)
                    // ESC t (tabela) · ESC a (alinhamento) · ESC E (negrito) · ESC M (fonte) · ESC d (avança) · ESC ! (modo)
                    if (c == 0x74 || c == 0x61 || c == 0x45 || c == 0x4d || c == 0x64 || c == 0x21)
                    {
                        if (i + 2 >= n) return false;
                        i += 3;
                        continue;
                    }
                    return false;
                }
                if (b == 0x1d) // GS
                {
                    if (i + 1 >= n) return false;
                    byte c = data[i + 1];
                    if (c == 0x21) // GS ! n (tamanho da letra)
                    {
                        if (i + 2 >= n) return false;
                        i += 3;
                        continue;
                    }
                    if (c == 0x56) // GS V m [n] (corte)
                    {
                        if (i + 2 >= n) return false;
                        byte m = data[i + 2];
                        if (m == 65 || m == 66)
                        {
                            if (i + 3 >= n) return false;
                            i += 4;
                            continue;
                        }
                        // Só os modos de corte sem parâmetro: outro m pode levar parâmetros e desalinhar a conferência
                        if (m == 0 || m == 1 || m == 48 || m == 49) { i += 3; continue; }
                        return false;
                    }
                    if (c == 0x76) // GS v 0 m xL xH yL yH + imagem (pulada sem interpretar)
                    {
                        if (i + 7 >= n || data[i + 2] != 0x30) return false;
                        byte m = data[i + 3];
                        if (m > 3 && (m < 48 || m > 51)) return false;
                        long width = data[i + 4] + data[i + 5] * 256L;
                        long height = data[i + 6] + data[i + 7] * 256L;
                        long size = width * height;
                        if (i + 8L + size > n) return false; // a imagem precisa caber no que veio
                        i += 8 + (int)size;
                        continue;
                    }
                    return false;
                }
                return false; // outro byte de controle (0x00–0x1F, 0x7F), DLE, FS...
            }
            return true;
        }

        // ------------------------------------------------------------------ limite de frequência

        /// <summary>
        /// Reserva a vez de um trabalho por link: no máximo 20 a cada 60 segundos. Cada link abre um processo novo,
        /// então os horários ficam num arquivo na pasta de configuração (junto do config.ini), protegido por um mutex.
        /// </summary>
        public static bool TakeSlot()
        {
            using (Mutex mutex = new Mutex(false, @"Local\ZapCakesPrint.Links"))
            {
                bool owned = false;
                try
                {
                    try { owned = mutex.WaitOne(5000); }
                    catch (AbandonedMutexException) { owned = true; } // o outro processo caiu: a vez é nossa
                    return TakeSlot(Path.Combine(Config.Dir, "links.txt"), DateTime.UtcNow);
                }
                finally
                {
                    if (owned) mutex.ReleaseMutex();
                }
            }
        }

        /// <summary>Mesma conta, com o arquivo e o horário informados (usado nos testes).</summary>
        public static bool TakeSlot(string file, DateTime now)
        {
            List<long> recent = new List<long>();
            try
            {
                if (File.Exists(file))
                {
                    foreach (string line in File.ReadAllLines(file, Encoding.ASCII))
                    {
                        long ticks;
                        if (!long.TryParse(line.Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out ticks)) continue;
                        // Só os do último minuto (horário no futuro: relógio mudou, descarta)
                        if (ticks > now.Ticks - Window.Ticks && ticks <= now.Ticks) recent.Add(ticks);
                    }
                }
            }
            catch (Exception) { /* arquivo ilegível: começa a contar de novo */ }
            if (recent.Count >= MaxJobs) return false;
            recent.Add(now.Ticks);
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                List<string> lines = new List<string>();
                foreach (long t in recent) lines.Add(t.ToString(CultureInfo.InvariantCulture));
                File.WriteAllLines(file, lines, Encoding.ASCII);
            }
            catch (Exception) { /* sem gravar: imprime assim mesmo */ }
            return true;
        }
    }
}
