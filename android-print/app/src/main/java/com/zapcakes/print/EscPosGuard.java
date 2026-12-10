package com.zapcakes.print;

import android.content.Context;
import android.content.SharedPreferences;

import java.util.ArrayList;
import java.util.List;

/**
 * Confere o cupom que chega por link antes de ir para a impressora. Qualquer site pode abrir o link "zapcakesprint:",
 * então só passam os comandos que o PDV gera (texto, alinhamento, negrito, tamanho, avanço, corte e imagem).
 * Abrir a gaveta (ESC p / DLE DC4), gravar configurações na memória da impressora (GS ( E...) e o resto: recusado.
 */
final class EscPosGuard {
    static final int MAX_BYTES = 512 * 1024;   // teto do cupom já decodificado
    static final int MAX_JOBS = 20;            // trabalhos por link...
    static final long WINDOW_MS = 60_000;      // ...a cada 60 segundos

    static final String REFUSED = "Impressão recusada: o cupom tem comandos que o ZapCakes Print não aceita.";
    static final String TOO_BIG = "Impressão recusada: o cupom é grande demais.";
    static final String TOO_MANY = "Muitas impressões seguidas. Espere um minuto e tente de novo.";

    private static final String PREFS = "guard";

    private EscPosGuard() {}

    // ---------------------------------------------------------------- comandos permitidos

    /** True se o trabalho só tem texto e comandos da lista. Um byte fora da lista recusa o trabalho inteiro. */
    static boolean allowed(byte[] data) {
        if (data == null || data.length > MAX_BYTES) return false;
        int n = data.length;
        int i = 0;
        while (i < n) {
            int b = data[i] & 0xff;
            if (b == 0x0a || b == 0x0d || (b >= 0x20 && b != 0x7f)) { i++; continue; } // texto (ASCII e PC860), LF e CR
            if (b == 0x1b) { // ESC
                if (i + 1 >= n) return false;
                int c = data[i + 1] & 0xff;
                if (c == 0x40) { i += 2; continue; } // ESC @ (inicia)
                // ESC t (tabela) · ESC a (alinhamento) · ESC E (negrito) · ESC M (fonte) · ESC d (avança) · ESC ! (modo)
                if (c == 0x74 || c == 0x61 || c == 0x45 || c == 0x4d || c == 0x64 || c == 0x21) {
                    if (i + 2 >= n) return false;
                    i += 3;
                    continue;
                }
                return false;
            }
            if (b == 0x1d) { // GS
                if (i + 1 >= n) return false;
                int c = data[i + 1] & 0xff;
                if (c == 0x21) { // GS ! n (tamanho da letra)
                    if (i + 2 >= n) return false;
                    i += 3;
                    continue;
                }
                if (c == 0x56) { // GS V m [n] (corte)
                    if (i + 2 >= n) return false;
                    int m = data[i + 2] & 0xff;
                    if (m == 65 || m == 66) {
                        if (i + 3 >= n) return false;
                        i += 4;
                        continue;
                    }
                    // Só os modos de corte sem parâmetro: outro m pode levar parâmetros e desalinhar a conferência
                    if (m == 0 || m == 1 || m == 48 || m == 49) { i += 3; continue; }
                    return false;
                }
                if (c == 0x76) { // GS v 0 m xL xH yL yH + imagem (pulada sem interpretar)
                    if (i + 7 >= n || (data[i + 2] & 0xff) != 0x30) return false;
                    int m = data[i + 3] & 0xff;
                    if (m > 3 && (m < 48 || m > 51)) return false;
                    long width = (data[i + 4] & 0xff) + (data[i + 5] & 0xff) * 256L;
                    long height = (data[i + 6] & 0xff) + (data[i + 7] & 0xff) * 256L;
                    long size = width * height;
                    if (i + 8L + size > n) return false; // a imagem precisa caber no que veio
                    i += 8 + (int) size;
                    continue;
                }
                return false;
            }
            return false; // outro byte de controle (0x00–0x1F, 0x7F), DLE, FS...
        }
        return true;
    }

    // ---------------------------------------------------------------- limite de frequência

    /** Reserva a vez de um trabalho por link: no máximo 20 a cada 60 segundos (horários guardados no aparelho). */
    static synchronized boolean takeSlot(Context c) {
        SharedPreferences p = c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        List<Long> recent = new ArrayList<>();
        for (String s : p.getString("links", "").split(",")) {
            try {
                long t = Long.parseLong(s.trim());
                // Só os do último minuto (horário no futuro: relógio mudou, descarta)
                if (t > now - WINDOW_MS && t <= now) recent.add(t);
            } catch (NumberFormatException ignored) {
                // vazio ou ilegível
            }
        }
        if (recent.size() >= MAX_JOBS) return false;
        recent.add(now);
        StringBuilder sb = new StringBuilder();
        for (Long t : recent) {
            if (sb.length() > 0) sb.append(',');
            sb.append(t);
        }
        p.edit().putString("links", sb.toString()).commit(); // grava já: o próximo link pode chegar em seguida
        return true;
    }
}
