package com.zapcakes.print;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.net.wifi.WifiNetworkSpecifier;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PatternMatcher;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;

/**
 * Assistente para impressora nova (de fábrica): leva a impressora para o Wi-Fi da loja sem abrir a página dela.
 * 1) Wi-Fi da loja (nome, senha e um IP livre para a impressora)
 * 2) Conectar na rede "Printer" que a impressora cria (o Android pede confirmação; o tablet continua com a internet da loja)
 * 3) Configurar a impressora (mesmo formulário da página dela)
 * 4) Esperar a impressora aparecer na rede da loja, salvar e imprimir um teste
 */
public class WizardActivity extends Activity {
    private static final String[] STEPS = {"Wi-Fi da loja", "Ligar a impressora", "Configurando", "Conferindo"};
    private static final int REQ_LOCATION = 7;

    private final Handler main = new Handler(Looper.getMainLooper());
    private LinearLayout content;
    private boolean destroyed;

    // dados do assistente
    private PrinterModule.LanInfo lan;
    private String ssid = "";
    private String key = "";
    private String printerIp = "";
    private String apPrefix = PrinterModule.DEFAULT_AP_PREFIX;
    private String apPass = "";
    private String moduleUser = PrinterModule.DEFAULT_USER;
    private String modulePass = PrinterModule.DEFAULT_PASS;
    private ConnectivityManager.NetworkCallback printerCallback;

    private EditText ssidField;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        content = Ui.page(this, "Impressora nova", "Assistente de configuração do ZapCakes Print");
        stepStore();
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            // Só para ler o nome do Wi-Fi atual (o Android exige a permissão de localização para isso)
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION}, REQ_LOCATION);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQ_LOCATION && ssidField != null && ssidField.getText().length() == 0) {
            String current = currentSsid();
            if (!current.isEmpty()) ssidField.setText(current);
        }
    }

    @Override
    protected void onDestroy() {
        destroyed = true;
        releasePrinterNetwork();
        super.onDestroy();
    }

    // ================================================================ etapa 1: Wi-Fi da loja

    private void stepStore() {
        content.removeAllViews();
        content.addView(Ui.stepper(this, 1, 4, STEPS));

        LinearLayout card = Ui.card(this);
        card.addView(Ui.text(this, "Qual é o Wi-Fi da loja?", 20, true, Ui.INK));
        card.addView(Ui.text(this, "A impressora vai entrar nesta rede. Deixe este aparelho conectado nela agora.", 15, false, Ui.MUTED), Ui.spaced(this, 4));

        lan = PrinterModule.lanInfo(this, null);
        TextView net = Ui.text(this, lan == null ? "Este aparelho está sem Wi-Fi. Conecte no Wi-Fi da loja e volte aqui."
                : "Este aparelho: " + lan.deviceIp + " · roteador " + lan.gateway, 14, false, lan == null ? Ui.RED : Ui.GREEN_DARK);
        card.addView(net, Ui.spaced(this, 10));

        card.addView(Ui.label(this, "Nome do Wi-Fi (2,4 GHz)"));
        ssidField = Ui.field(this, "Ex.: MSR", InputType.TYPE_CLASS_TEXT);
        ssidField.setText(ssid.isEmpty() ? currentSsid() : ssid);
        card.addView(ssidField);

        card.addView(Ui.label(this, "Senha do Wi-Fi"));
        EditText keyField = Ui.passwordField(this, "Senha da rede da loja");
        keyField.setText(key);
        card.addView(keyField);

        card.addView(Ui.label(this, "Endereço da impressora na loja"));
        EditText ipField = Ui.field(this, "Procurando um endereço livre…", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        ipField.setText(printerIp);
        card.addView(ipField);
        TextView ipHint = Ui.text(this, "Escolhido sozinho entre os endereços livres da rede. Pode trocar se quiser.", 13, false, Ui.MUTED);
        card.addView(ipHint, Ui.spaced(this, 6));
        content.addView(card, Ui.spaced(this, 16));

        if (lan != null && printerIp.isEmpty()) {
            new Thread(() -> {
                String ip = PrinterModule.freeIp(lan);
                main.post(() -> { if (!destroyed && ipField.getText().length() == 0) ipField.setText(ip); });
            }).start();
        }

        Button next = Ui.primary(this, "Continuar");
        next.setOnClickListener(v -> {
            lan = PrinterModule.lanInfo(this, null);
            if (lan == null) { toastError(net, "Conecte este aparelho no Wi-Fi da loja."); return; }
            ssid = ssidField.getText().toString().trim();
            key = keyField.getText().toString();
            printerIp = ipField.getText().toString().trim();
            if (ssid.isEmpty()) { toastError(net, "Informe o nome do Wi-Fi da loja."); return; }
            if (!key.isEmpty() && key.length() < 8) { toastError(net, "A senha do Wi-Fi tem pelo menos 8 caracteres."); return; }
            if (!printerIp.startsWith(lan.base())) { toastError(net, "O endereço da impressora precisa começar com " + lan.base()); return; }
            stepPrinter();
        });
        content.addView(next, Ui.spaced(this, 16));
    }

    private String currentSsid() {
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            WifiInfo info = wm == null ? null : wm.getConnectionInfo();
            String s = info == null ? null : info.getSSID();
            if (s == null || s.contains("unknown ssid")) return "";
            return s.replaceAll("^\"|\"$", "");
        } catch (Exception e) {
            return "";
        }
    }

    // ================================================================ etapa 2: ligar e conectar na impressora

    private void stepPrinter() {
        content.removeAllViews();
        content.addView(Ui.stepper(this, 2, 4, STEPS));

        LinearLayout card = Ui.card(this);
        card.addView(Ui.text(this, "Ligue a impressora nova", 20, true, Ui.INK));
        card.addView(Ui.text(this, "Com papel e ligada na tomada, ela cria uma rede Wi-Fi própria chamada \"" + apPrefix + "\". "
                + "Toque em Conectar e escolha essa rede na janela do Android. Este aparelho continua com a internet da loja.", 15, false, Ui.MUTED), Ui.spaced(this, 4));

        TextView status = Ui.text(this, "", 14, false, Ui.MUTED);
        card.addView(status, Ui.spaced(this, 10));

        // Avançado: nome e senha da rede da impressora (alguns modelos têm senha)
        TextView advToggle = Ui.text(this, "Avançado ▸", 14, true, Ui.GREEN_DARK);
        advToggle.setPadding(0, Ui.dp(this, 12), 0, 0);
        LinearLayout adv = new LinearLayout(this);
        adv.setOrientation(LinearLayout.VERTICAL);
        adv.setVisibility(View.GONE);
        adv.addView(Ui.label(this, "Nome da rede da impressora (começo)"));
        EditText apField = Ui.field(this, "Printer", InputType.TYPE_CLASS_TEXT);
        apField.setText(apPrefix);
        adv.addView(apField);
        adv.addView(Ui.label(this, "Senha da rede da impressora (se tiver)"));
        EditText apPassField = Ui.passwordField(this, "Em branco se a rede for aberta");
        apPassField.setText(apPass);
        adv.addView(apPassField);
        advToggle.setOnClickListener(v -> {
            boolean show = adv.getVisibility() != View.VISIBLE;
            adv.setVisibility(show ? View.VISIBLE : View.GONE);
            advToggle.setText(show ? "Avançado ▾" : "Avançado ▸");
        });
        card.addView(advToggle);
        card.addView(adv);
        content.addView(card, Ui.spaced(this, 16));

        LinearLayout row = Ui.row(this);
        Button back = Ui.secondary(this, "Voltar");
        back.setOnClickListener(v -> { releasePrinterNetwork(); stepStore(); });
        Button connect = Ui.primary(this, Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? "Conectar" : "Já conectei");
        row.addView(back, Ui.weight(this, 0));
        row.addView(connect, Ui.weight(this, 10));
        content.addView(row, Ui.spaced(this, 16));

        connect.setOnClickListener(v -> {
            apPrefix = apField.getText().toString().trim().isEmpty() ? PrinterModule.DEFAULT_AP_PREFIX : apField.getText().toString().trim();
            apPass = apPassField.getText().toString();
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                // Android 9 ou anterior: o próprio usuário conecta na rede "Printer" nas configurações de Wi-Fi
                stepConfigure(null);
                return;
            }
            connect.setEnabled(false);
            status.setTextColor(Ui.MUTED);
            status.setText("Procurando a rede \"" + apPrefix + "\"… escolha a impressora na janela do Android.");
            requestPrinterNetwork(new NetCallback() {
                @Override public void available(Network network) { stepConfigure(network); }
                @Override public void unavailable() {
                    connect.setEnabled(true);
                    status.setTextColor(Ui.RED);
                    status.setText("Não conectou na impressora. Confira se ela está ligada, perto do aparelho, e tente de novo. "
                            + "Se a rede dela tiver outro nome, ajuste em Avançado.");
                }
            });
        });
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            status.setText("Neste Android, conecte o aparelho na rede \"" + apPrefix + "\" pelas configurações de Wi-Fi e depois toque em Já conectei.");
        }
    }

    interface NetCallback {
        void available(Network network);
        void unavailable();
    }

    private void requestPrinterNetwork(NetCallback cb) {
        releasePrinterNetwork();
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        WifiNetworkSpecifier.Builder spec = new WifiNetworkSpecifier.Builder()
                .setSsidPattern(new PatternMatcher(apPrefix, PatternMatcher.PATTERN_PREFIX));
        if (!apPass.isEmpty()) spec.setWpa2Passphrase(apPass);
        NetworkRequest req = new NetworkRequest.Builder()
                .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .setNetworkSpecifier(spec.build())
                .build();
        final boolean[] done = {false};
        printerCallback = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network network) {
                main.post(() -> { if (!done[0] && !destroyed) { done[0] = true; cb.available(network); } });
            }
            @Override public void onUnavailable() {
                main.post(() -> { if (!done[0] && !destroyed) { done[0] = true; printerCallback = null; cb.unavailable(); } });
            }
        };
        try {
            cm.requestNetwork(req, printerCallback, 60_000);
        } catch (Exception e) {
            printerCallback = null;
            cb.unavailable();
        }
    }

    private void releasePrinterNetwork() {
        if (printerCallback == null) return;
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            cm.unregisterNetworkCallback(printerCallback);
        } catch (Exception ignored) {
            // já liberada
        }
        printerCallback = null;
    }

    // ================================================================ etapa 3: configurar

    private void stepConfigure(Network printerNet) {
        content.removeAllViews();
        content.addView(Ui.stepper(this, 3, 4, STEPS));
        LinearLayout card = Ui.card(this);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.addView(Ui.spinner(this));
        TextView title = Ui.text(this, "Configurando a impressora", 20, true, Ui.INK);
        title.setGravity(Gravity.CENTER);
        card.addView(title, Ui.spaced(this, 12));
        TextView status = Ui.text(this, "Conectado na rede da impressora. Conferindo o modelo…", 15, false, Ui.MUTED);
        status.setGravity(Gravity.CENTER);
        card.addView(status, Ui.spaced(this, 6));
        content.addView(card, Ui.spaced(this, 16));

        new Thread(() -> {
            String host = PrinterModule.moduleIp(this, printerNet);
            String problem = PrinterModule.probe(printerNet, host, moduleUser, modulePass);
            if (problem != null) {
                main.post(() -> { if (!destroyed) stepModuleError(printerNet, problem); });
                return;
            }
            main.post(() -> status.setText("Enviando o Wi-Fi \"" + ssid + "\" e o endereço " + printerIp + "…"));
            String err = PrinterModule.configure(printerNet, host, moduleUser, modulePass,
                    ssid, key, printerIp, lan.mask(), lan.gateway, lan.dns);
            main.post(() -> {
                if (destroyed) return;
                if (err != null) stepModuleError(printerNet, err);
                else { releasePrinterNetwork(); stepVerify(); }
            });
        }).start();
    }

    /** Erro ao falar com a impressora: mostra o motivo e deixa ajustar o login dela. */
    private void stepModuleError(Network printerNet, String problem) {
        content.removeAllViews();
        content.addView(Ui.stepper(this, 3, 4, STEPS));
        LinearLayout card = Ui.card(this);
        card.addView(Ui.text(this, "Não deu para configurar", 20, true, Ui.INK));
        card.addView(Ui.text(this, problem, 15, false, Ui.RED), Ui.spaced(this, 6));
        card.addView(Ui.label(this, "Usuário da impressora"));
        EditText user = Ui.field(this, "admin", InputType.TYPE_CLASS_TEXT);
        user.setText(moduleUser);
        card.addView(user);
        card.addView(Ui.label(this, "Senha da impressora"));
        EditText pass = Ui.passwordField(this, "admin");
        pass.setText(modulePass);
        card.addView(pass);
        card.addView(Ui.text(this, "De fábrica costuma ser admin / admin.", 13, false, Ui.MUTED), Ui.spaced(this, 6));
        content.addView(card, Ui.spaced(this, 16));

        LinearLayout row = Ui.row(this);
        Button back = Ui.secondary(this, "Início");
        back.setOnClickListener(v -> { releasePrinterNetwork(); stepStore(); });
        Button retry = Ui.primary(this, "Tentar de novo");
        retry.setOnClickListener(v -> {
            moduleUser = user.getText().toString().trim().isEmpty() ? PrinterModule.DEFAULT_USER : user.getText().toString().trim();
            modulePass = pass.getText().toString();
            stepConfigure(printerNet);
        });
        row.addView(back, Ui.weight(this, 0));
        row.addView(retry, Ui.weight(this, 10));
        content.addView(row, Ui.spaced(this, 16));
    }

    // ================================================================ etapa 4: conferir na rede da loja

    private void stepVerify() {
        content.removeAllViews();
        content.addView(Ui.stepper(this, 4, 4, STEPS));
        LinearLayout card = Ui.card(this);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.addView(Ui.spinner(this));
        TextView title = Ui.text(this, "Esperando a impressora entrar no Wi-Fi", 20, true, Ui.INK);
        title.setGravity(Gravity.CENTER);
        card.addView(title, Ui.spaced(this, 12));
        TextView status = Ui.text(this, "Ela reinicia e entra no \"" + ssid + "\". Leva até 1 minuto.", 15, false, Ui.MUTED);
        status.setGravity(Gravity.CENTER);
        card.addView(status, Ui.spaced(this, 6));
        content.addView(card, Ui.spaced(this, 16));

        new Thread(() -> {
            long until = System.currentTimeMillis() + 90_000;
            boolean found = false;
            while (!destroyed && System.currentTimeMillis() < until) {
                try (Socket s = new Socket()) {
                    s.connect(new InetSocketAddress(printerIp, Printer.DEFAULT_PORT), 2000);
                    found = true;
                    break;
                } catch (IOException e) {
                    try { Thread.sleep(2500); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); break; }
                }
            }
            if (destroyed) return;
            if (!found) { main.post(this::stepNotFound); return; }
            Printer.save(this, printerIp, Printer.DEFAULT_PORT);
            String testErr = null;
            try { Printer.send(printerIp, Printer.DEFAULT_PORT, Printer.testReceipt(printerIp, Printer.DEFAULT_PORT)); }
            catch (Exception e) { testErr = PrintActivity.reason(e); }
            final String err = testErr;
            main.post(() -> { if (!destroyed) stepDone(err); });
        }).start();
    }

    private void stepNotFound() {
        content.removeAllViews();
        content.addView(Ui.stepper(this, 4, 4, STEPS));
        LinearLayout card = Ui.card(this);
        card.addView(Ui.text(this, "A impressora não apareceu no Wi-Fi da loja", 20, true, Ui.INK));
        card.addView(Ui.text(this, "Confira:\n• A senha do Wi-Fi \"" + ssid + "\" está certa?\n• O Wi-Fi da loja tem rede de 2,4 GHz? (a impressora não usa 5 GHz)\n"
                + "• A impressora está perto do roteador?\n\nSe a rede \"" + apPrefix + "\" ainda aparecer, refaça o assistente com os dados corrigidos.", 15, false, Ui.MUTED), Ui.spaced(this, 8));
        content.addView(card, Ui.spaced(this, 16));
        LinearLayout row = Ui.row(this);
        Button restart = Ui.secondary(this, "Refazer");
        restart.setOnClickListener(v -> stepStore());
        Button retry = Ui.primary(this, "Procurar de novo");
        retry.setOnClickListener(v -> stepVerify());
        row.addView(restart, Ui.weight(this, 0));
        row.addView(retry, Ui.weight(this, 10));
        content.addView(row, Ui.spaced(this, 16));
    }

    private void stepDone(String testErr) {
        content.removeAllViews();
        LinearLayout card = Ui.card(this);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView check = Ui.text(this, "✓", 56, true, Ui.GREEN);
        check.setGravity(Gravity.CENTER);
        card.addView(check);
        TextView title = Ui.text(this, "Impressora pronta!", 24, true, Ui.INK);
        title.setGravity(Gravity.CENTER);
        card.addView(title);
        TextView body = Ui.text(this, "Ela está no Wi-Fi \"" + ssid + "\" com o endereço " + printerIp + " e já ficou salva no ZapCakes Print.\n\n"
                + (testErr == null ? "Saiu um cupom de teste na impressora." : "O cupom de teste não saiu: " + testErr), 15, false, testErr == null ? Ui.MUTED : Ui.AMBER);
        body.setGravity(Gravity.CENTER);
        card.addView(body, Ui.spaced(this, 8));
        content.addView(card, Ui.spaced(this, 24));
        Button finish = Ui.primary(this, "Concluir");
        finish.setOnClickListener(v -> finish());
        content.addView(finish, Ui.spaced(this, 16));
    }

    private void toastError(TextView target, String msg) {
        target.setTextColor(Ui.RED);
        target.setText(msg);
    }
}
