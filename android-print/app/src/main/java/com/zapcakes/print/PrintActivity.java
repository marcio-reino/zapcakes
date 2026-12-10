package com.zapcakes.print;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.widget.Toast;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;

/**
 * Recebe o cupom do PDV e imprime, sem abrir tela.
 * O PDV (Chrome) abre o link: intent:base64,<bytes ESC/POS em base64>#Intent;scheme=zapcakesprint;package=com.zapcakes.print;end;
 * e o Android entrega aqui como "zapcakesprint:base64,<...>".
 */
public class PrintActivity extends Activity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Context app = getApplicationContext();
        finish(); // volta para o PDV na hora; a impressão segue por trás

        // Qualquer site pode abrir o link: limite de trabalhos por minuto, teto de tamanho e só os comandos do PDV
        if (!EscPosGuard.takeSlot(app)) {
            toast(app, EscPosGuard.TOO_MANY);
            return;
        }
        boolean[] tooBig = {false};
        byte[] data = decode(getIntent(), tooBig);
        if (tooBig[0]) {
            toast(app, EscPosGuard.TOO_BIG);
            return;
        }
        if (data == null || data.length == 0) {
            toast(app, "ZapCakes Print: cupom vazio ou inválido");
            return;
        }
        if (!EscPosGuard.allowed(data)) {
            toast(app, EscPosGuard.REFUSED);
            return;
        }
        if (!Printer.configured(app)) {
            toast(app, "ZapCakes Print: configure a impressora");
            Intent open = new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            app.startActivity(open);
            return;
        }
        final String host = Printer.host(app);
        final int port = Printer.port(app);
        new Thread(() -> {
            try {
                Printer.send(app, host, port, data);
                toast(app, "Cupom impresso");
            } catch (Exception e) {
                toast(app, "Não foi possível imprimir em " + host + ": " + reason(e));
            }
        }, "zapcakes-print").start();
    }

    /**
     * "zapcakesprint:base64,AAAA" → bytes. Tolera o "+" virar espaço e o texto vir codificado (%2B...).
     * Cupom maior que EscPosGuard.MAX_BYTES: devolve null com tooBig[0] = true.
     */
    static byte[] decode(Intent intent, boolean[] tooBig) {
        String s = intent == null ? null : intent.getDataString();
        if (s == null) return null;
        int i = s.indexOf("base64,");
        if (i < 0) return null;
        String b64 = s.substring(i + 7);
        try {
            if (b64.contains("%")) b64 = URLDecoder.decode(b64, StandardCharsets.UTF_8.name());
        } catch (Exception ignored) {
            // segue com o texto como veio
        }
        b64 = b64.replace(' ', '+').trim();
        // Texto maior que o teto já em base64: nem decodifica
        if (b64.length() > (EscPosGuard.MAX_BYTES / 3 + 1) * 4) { tooBig[0] = true; return null; }
        byte[] data;
        try {
            data = Base64.decode(b64, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            return null;
        }
        if (data.length > EscPosGuard.MAX_BYTES) { tooBig[0] = true; return null; }
        return data;
    }

    static String reason(Exception e) {
        String m = e.getMessage();
        if (m == null) return e.getClass().getSimpleName();
        if (m.contains("timed out") || m.contains("timeout")) return "a impressora não respondeu (está ligada e na mesma rede?)";
        if (m.contains("ECONNREFUSED") || m.contains("refused")) return "conexão recusada (confira o IP e a porta)";
        if (m.contains("EHOSTUNREACH") || m.contains("ENETUNREACH")) return "impressora fora da rede deste aparelho";
        return m;
    }

    private static void toast(Context c, String msg) {
        new Handler(Looper.getMainLooper()).post(() -> Toast.makeText(c, msg, Toast.LENGTH_LONG).show());
    }
}
