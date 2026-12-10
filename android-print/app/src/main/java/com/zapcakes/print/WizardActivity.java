package com.zapcakes.print;

import android.Manifest;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.wifi.ScanResult;
import android.location.LocationManager;
import android.net.MacAddress;
import android.provider.Settings;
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
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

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
    /** Começo do endereço físico (BSSID) do módulo Wi-Fi conhecido (fabricante do módulo da SMX-T80C-WF). */
    private static final String KNOWN_MODULE = "a0:ac:78";
    private static final String NOT_PRINTER_MSG = "Esta rede não parece de uma impressora. Só continue se tiver certeza: "
            + "o nome e a senha do Wi-Fi da loja serão enviados para ela.";
    private static final String UNKNOWN_MAKER_MSG = "Não reconhecemos o fabricante desta impressora. "
            + "Confira se é mesmo a sua impressora antes de enviar a senha do Wi-Fi.";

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
    private String chosenSsid = "";   // rede da impressora escolhida na lista do app
    private String chosenBssid = "";
    private boolean chosenSecured;
    private int verifyRun;              // cada espera nova invalida a anterior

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
        unregisterScanReceiver();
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
        LinearLayout ssidRow = Ui.row(this);
        ssidRow.setGravity(Gravity.CENTER_VERTICAL);
        ssidField = Ui.field(this, "Ex.: MSR", InputType.TYPE_CLASS_TEXT);
        ssidField.setText(ssid.isEmpty() ? currentSsid() : ssid);
        ssidRow.addView(ssidField, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        Button scanWifi = Ui.secondary(this, "Procurar redes");
        LinearLayout.LayoutParams scanLp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.MATCH_PARENT);
        scanLp.leftMargin = Ui.dp(this, 8);
        ssidRow.addView(scanWifi, scanLp);
        card.addView(ssidRow);
        TextView scanStatus = Ui.text(this, "", 13, false, Ui.MUTED);
        scanStatus.setVisibility(View.GONE);
        card.addView(scanStatus, Ui.spaced(this, 6));
        LinearLayout wifiList = new LinearLayout(this);
        wifiList.setOrientation(LinearLayout.VERTICAL);
        card.addView(wifiList);
        scanWifi.setOnClickListener(v -> scanWifi(scanWifi, scanStatus, wifiList));

        card.addView(Ui.label(this, "Senha do Wi-Fi"));
        EditText keyField = Ui.passwordField(this, "Senha");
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

    // ---------------------------------------------------------------- busca de redes Wi-Fi

    private BroadcastReceiver scanReceiver;

    interface ScanDone {
        void done(List<ScanResult> results);
    }

    /**
     * Busca os Wi-Fi ao redor e entrega a lista. O Android exige a permissão de localização e a Localização ligada;
     * sem elas, avisa no status (com botão para abrir a Localização) e devolve false.
     */
    private boolean scanNearby(Button button, TextView status, LinearLayout list, String waiting, ScanDone done) {
        status.setVisibility(View.VISIBLE);
        list.removeAllViews();
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            status.setTextColor(Ui.AMBER);
            status.setText("Permita o acesso à localização para ver as redes Wi-Fi (o Android exige isso) e toque em procurar de novo.");
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION}, REQ_LOCATION);
            return false;
        }
        if (!locationOn()) {
            status.setTextColor(Ui.AMBER);
            status.setText("A Localização do aparelho está desligada. Sem ela o Android não mostra as redes Wi-Fi. Ligue e toque em procurar de novo.");
            Button open = Ui.secondary(this, "Abrir a Localização");
            open.setOnClickListener(v -> {
                try { startActivity(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)); } catch (Exception ignored) { /* sem a tela */ }
            });
            list.addView(open, Ui.spaced(this, 6));
            return false;
        }
        WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wm == null) return false;
        button.setEnabled(false);
        status.setTextColor(Ui.MUTED);
        status.setText(waiting);
        unregisterScanReceiver();
        final boolean[] shown = {false};
        Runnable show = () -> {
            if (shown[0] || destroyed) return;
            shown[0] = true;
            unregisterScanReceiver();
            button.setEnabled(true);
            List<ScanResult> results;
            try { results = wm.getScanResults(); } catch (SecurityException e) { results = new ArrayList<>(); }
            done.done(results == null ? new ArrayList<>() : results);
        };
        scanReceiver = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent i) { main.post(show); }
        };
        registerReceiver(scanReceiver, new IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION));
        boolean started;
        try { started = wm.startScan(); } catch (Exception e) { started = false; }
        // O Android limita buscas seguidas: sem busca nova, mostra o que já conhece
        main.postDelayed(show, started ? 6000 : 300);
        return true;
    }

    private boolean locationOn() {
        LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (lm == null) return true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) return lm.isLocationEnabled();
        return lm.isProviderEnabled(LocationManager.GPS_PROVIDER) || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
    }

    /** Nome de rede que parece ser de impressora (a "Printer" de fábrica ou nomes comuns de térmicas). */
    private boolean looksLikePrinter(String ssid) {
        if (ssid == null) return false;
        String n = ssid.toLowerCase(Locale.ROOT);
        if (n.startsWith(apPrefix.toLowerCase(Locale.ROOT))) return true;
        return n.contains("print") || n.contains("xp-") || n.startsWith("pos") || n.contains("hprt") || n.startsWith("hf-") || n.contains("thermal");
    }

    /**
     * Modelo da impressora pela rede que ela cria: nome da rede e o começo do endereço físico (BSSID) do módulo Wi-Fi.
     * a0:ac:78 é o módulo da SMX-T80C-WF da loja (mesma máquina da GS-T80C-WF, fabricada pela Xprinter).
     */
    private static String modelOf(ScanResult r) {
        String n = r.SSID == null ? "" : r.SSID.toLowerCase(Locale.ROOT);
        String mac = r.BSSID == null ? "" : r.BSSID.toLowerCase(Locale.ROOT);
        if (n.startsWith("printer") && mac.startsWith(KNOWN_MODULE)) return "SMX-T80C-WF · térmica 80 mm";
        if (n.startsWith("printer")) return "Térmica 80 mm Wi-Fi (compatível com SMX-T80C-WF)";
        if (n.contains("xprinter") || n.contains("xp-")) return "Xprinter";
        if (n.contains("hprt")) return "HPRT";
        if (n.startsWith("pos")) return "Impressora POS";
        return "Impressora";
    }

    /** O BSSID é do módulo Wi-Fi conhecido (vazio ou outro fabricante: false). */
    private static boolean knownMaker(String bssid) {
        return bssid != null && bssid.toLowerCase(Locale.ROOT).startsWith(KNOWN_MODULE);
    }

    /** Antes de mandar a senha do Wi-Fi da loja: fabricante desconhecido pede confirmação; conhecido segue direto. */
    private void confirmMaker(String bssid, Runnable go) {
        if (knownMaker(bssid)) go.run();
        else Ui.confirm(this, "Impressora desconhecida", UNKNOWN_MAKER_MSG, "Continuar mesmo assim", go);
    }

    /** BSSID do Wi-Fi em que o aparelho está agora (vazio se o Android não informar). */
    private String connectedBssid() {
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            WifiInfo info = wm == null ? null : wm.getConnectionInfo();
            String b = info == null ? null : info.getBSSID();
            if (b == null || b.equals("02:00:00:00:00:00")) return ""; // sem permissão o Android devolve esse
            return b;
        } catch (Exception e) {
            return "";
        }
    }

    private static boolean isOpen(ScanResult r) {
        String c = r.capabilities == null ? "" : r.capabilities;
        return !(c.contains("WPA") || c.contains("WEP") || c.contains("SAE") || c.contains("PSK") || c.contains("EAP"));
    }

    /** A rede da impressora ainda está no ar (pelo que o Android já viu). */
    private boolean printerApOnAir() {
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm == null) return false;
            for (ScanResult r : wm.getScanResults()) {
                if (r.SSID != null && (r.SSID.equals(chosenSsid) || r.SSID.toLowerCase(Locale.ROOT).startsWith(apPrefix.toLowerCase(Locale.ROOT)))) return true;
            }
        } catch (Exception ignored) {
            // sem permissão: não dá para saber
        }
        return false;
    }

    /** Lista os Wi-Fi ao redor para escolher a rede da loja. */
    private void scanWifi(Button button, TextView status, LinearLayout list) {
        scanNearby(button, status, list, "Procurando redes Wi-Fi…", results -> showNetworks(results, status, list));
    }

    private void unregisterScanReceiver() {
        if (scanReceiver == null) return;
        try { unregisterReceiver(scanReceiver); } catch (Exception ignored) { /* já saiu */ }
        scanReceiver = null;
    }

    private void showNetworks(List<ScanResult> results, TextView status, LinearLayout list) {
        // Uma linha por nome (a de sinal mais forte), sem as redes da própria impressora
        Map<String, ScanResult> best = new LinkedHashMap<>();
        Map<String, Boolean> has24 = new LinkedHashMap<>();
        for (ScanResult r : results) {
            String name = r.SSID;
            if (name == null || name.trim().isEmpty() || looksLikePrinter(name)) continue;
            boolean is24 = r.frequency < 3000;
            has24.put(name, Boolean.TRUE.equals(has24.get(name)) || is24);
            ScanResult cur = best.get(name);
            if (cur == null || r.level > cur.level) best.put(name, r);
        }
        List<ScanResult> sorted = new ArrayList<>(best.values());
        sorted.sort((a, b) -> Integer.compare(b.level, a.level));
        list.removeAllViews();
        if (sorted.isEmpty()) {
            status.setTextColor(Ui.AMBER);
            status.setText("Nenhuma rede encontrada. Confira se a Localização do aparelho está ligada e tente de novo.");
            return;
        }
        status.setTextColor(Ui.MUTED);
        status.setText("Toque na rede da loja:");
        for (ScanResult r : sorted) {
            boolean ok24 = Boolean.TRUE.equals(has24.get(r.SSID));
            String signal = r.level >= -60 ? "sinal forte" : r.level >= -75 ? "sinal bom" : "sinal fraco";
            String band = ok24 ? "2,4 GHz" : "só 5 GHz · a impressora não usa";
            Button b = Ui.secondary(this, r.SSID + "\n" + band + " · " + signal);
            b.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 15);
            b.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
            if (!ok24) b.setTextColor(Ui.MUTED);
            b.setOnClickListener(v -> {
                ssidField.setText(r.SSID);
                list.removeAllViews();
                status.setTextColor(Ui.GREEN_DARK);
                status.setText(ok24 ? "Rede escolhida: " + r.SSID : "Atenção: \"" + r.SSID + "\" parece ser só 5 GHz. A impressora precisa de 2,4 GHz.");
            });
            list.addView(b, Ui.spaced(this, 6));
        }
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
        chosenSsid = "";
        chosenBssid = "";

        LinearLayout card = Ui.card(this);
        card.addView(Ui.text(this, "Ligue a impressora nova", 20, true, Ui.INK));
        card.addView(Ui.text(this, "Com papel e ligada na tomada, ela cria uma rede Wi-Fi própria (normalmente \"" + apPrefix + "\"). "
                + "Toque nela na lista abaixo. Este aparelho continua com a internet da loja.", 15, false, Ui.MUTED), Ui.spaced(this, 4));

        TextView status = Ui.text(this, "", 14, false, Ui.MUTED);
        card.addView(status, Ui.spaced(this, 10));
        LinearLayout printerList = new LinearLayout(this);
        printerList.setOrientation(LinearLayout.VERTICAL);
        card.addView(printerList);
        Button rescan = Ui.secondary(this, "Procurar de novo");
        card.addView(rescan, Ui.spaced(this, 10));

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
        back.setOnClickListener(v -> { releasePrinterNetwork(); unregisterScanReceiver(); stepStore(); });
        row.addView(back, Ui.weight(this, 0));
        boolean legacy = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q;
        if (legacy) {
            // Android 9 ou anterior: o próprio usuário conecta na rede da impressora nas configurações de Wi-Fi
            Button done = Ui.primary(this, "Já conectei");
            done.setOnClickListener(v -> {
                // Confere o fabricante da rede em que o aparelho entrou (sem essa informação, a escolhida na lista)
                String bssid = connectedBssid();
                confirmMaker(bssid.isEmpty() ? chosenBssid : bssid, () -> stepConfigure(null));
            });
            row.addView(done, Ui.weight(this, 10));
        }
        content.addView(row, Ui.spaced(this, 16));

        Runnable readAdvanced = () -> {
            apPrefix = apField.getText().toString().trim().isEmpty() ? PrinterModule.DEFAULT_AP_PREFIX : apField.getText().toString().trim();
            apPass = apPassField.getText().toString();
        };
        Runnable scan = () -> {
            readAdvanced.run();
            scanNearby(rescan, status, printerList, "Procurando a rede da impressora…",
                    results -> showPrinterNetworks(results, status, printerList, rescan, legacy, adv, advToggle, readAdvanced));
        };
        rescan.setOnClickListener(v -> scan.run());
        scan.run();
    }

    /** Mostra, na própria tela do app, as redes que parecem ser de impressora (e as outras abertas, por garantia). */
    private void showPrinterNetworks(List<ScanResult> results, TextView status, LinearLayout list, Button rescan, boolean legacy,
                                     LinearLayout adv, TextView advToggle, Runnable readAdvanced) {
        Map<String, ScanResult> printers = new LinkedHashMap<>();
        Map<String, ScanResult> others = new LinkedHashMap<>();
        for (ScanResult r : results) {
            if (r.SSID == null || r.SSID.trim().isEmpty() || r.SSID.equals(ssid)) continue;
            Map<String, ScanResult> target = looksLikePrinter(r.SSID) ? printers : isOpen(r) && r.frequency < 3000 ? others : null;
            if (target == null) continue;
            ScanResult cur = target.get(r.SSID);
            if (cur == null || r.level > cur.level) target.put(r.SSID, r);
        }
        list.removeAllViews();
        if (printers.isEmpty() && others.isEmpty()) {
            status.setTextColor(Ui.AMBER);
            status.setText("A rede da impressora não apareceu. Confira:\n"
                    + "• A impressora está ligada, com papel e perto do aparelho?\n"
                    + "• Se ela já foi configurada antes, ela não cria a rede própria. Se ela já estiver no Wi-Fi da loja, "
                    + "use Procurar na tela inicial do app. Se não, volte ela para o modo de fábrica (veja o manual dela) e procure de novo.");
            return;
        }
        status.setTextColor(Ui.MUTED);
        status.setText(printers.isEmpty() ? "Nenhuma rede com nome de impressora. Se a dela tiver outro nome, toque nela:" : "Toque na rede da impressora:");
        List<ScanResult> sorted = new ArrayList<>(printers.values());
        sorted.sort((a, b) -> Integer.compare(b.level, a.level));
        List<ScanResult> rest = new ArrayList<>(others.values());
        rest.sort((a, b) -> Integer.compare(b.level, a.level));
        sorted.addAll(rest);
        for (ScanResult r : sorted) {
            boolean printer = printers.containsKey(r.SSID);
            boolean open = isOpen(r);
            String signal = r.level >= -60 ? "sinal forte" : r.level >= -75 ? "sinal bom" : "sinal fraco";
            Button b = printer ? Ui.primary(this, modelOf(r) + "\nRede \"" + r.SSID + "\"" + (open ? "" : " · com senha") + " · " + signal)
                    : Ui.secondary(this, r.SSID + "\nrede aberta · " + signal);
            b.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 15);
            b.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
            b.setOnClickListener(v -> {
                readAdvanced.run();
                if (!open && apPass.isEmpty()) {
                    adv.setVisibility(View.VISIBLE);
                    advToggle.setText("Avançado ▾");
                    status.setTextColor(Ui.AMBER);
                    status.setText("A rede \"" + r.SSID + "\" tem senha. Digite a senha da rede da impressora em Avançado e toque nela de novo.");
                    return;
                }
                Runnable choose = () -> choosePrinterNetwork(r, open, status, list, rescan, legacy);
                // Rede sem nome de impressora: o Wi-Fi da loja (nome e senha) iria para ela, então pergunta antes
                if (printer) choose.run();
                else Ui.confirm(this, "Esta rede é da impressora?", NOT_PRINTER_MSG, "Continuar mesmo assim", choose);
            });
            list.addView(b, Ui.spaced(this, 6));
        }
    }

    /** Rede da impressora escolhida na lista: guarda e conecta (no Android 9 ou anterior, o usuário conecta). */
    private void choosePrinterNetwork(ScanResult r, boolean open, TextView status, LinearLayout list, Button rescan, boolean legacy) {
        chosenSsid = r.SSID;
        chosenSecured = !open;
        chosenBssid = r.BSSID == null ? "" : r.BSSID;
        if (legacy) {
            // O fabricante é conferido no Já conectei, pela rede em que o aparelho entrou
            status.setTextColor(Ui.MUTED);
            status.setText("Neste Android, conecte o aparelho na rede \"" + r.SSID + "\" pelas configurações de Wi-Fi e depois toque em Já conectei.");
            return;
        }
        // A conexão fica presa a este BSSID: é nele que a senha do Wi-Fi da loja vai chegar
        confirmMaker(chosenBssid, () -> {
            if (destroyed) return;
            list.removeAllViews();
            rescan.setEnabled(false);
            status.setTextColor(Ui.MUTED);
            status.setText("Conectando na rede \"" + r.SSID + "\"… confirme na janela do Android.");
            requestPrinterNetwork(new NetCallback() {
                @Override public void available(Network network) { stepConfigure(network); }
                @Override public void unavailable() {
                    rescan.setEnabled(true);
                    status.setTextColor(Ui.RED);
                    status.setText("Não conectou na rede \"" + r.SSID + "\". Confira se a impressora está ligada e perto do aparelho e toque em Procurar de novo.");
                }
            });
        });
    }

    interface NetCallback {
        void available(Network network);
        void unavailable();
    }

    private void requestPrinterNetwork(NetCallback cb) {
        releasePrinterNetwork();
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        WifiNetworkSpecifier.Builder spec = new WifiNetworkSpecifier.Builder();
        if (!chosenSsid.isEmpty()) {
            // Rede escolhida na lista do app: o Android só pede para confirmar essa rede
            spec.setSsid(chosenSsid);
            if (!chosenBssid.isEmpty()) {
                try { spec.setBssid(MacAddress.fromString(chosenBssid)); } catch (Exception ignored) { /* só pelo nome */ }
            }
        } else {
            spec.setSsidPattern(new PatternMatcher(apPrefix, PatternMatcher.PATTERN_PREFIX));
        }
        if (!apPass.isEmpty() && (chosenSsid.isEmpty() || chosenSecured)) spec.setWpa2Passphrase(apPass);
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
        TextView status = Ui.text(this, "Ela reinicia e entra no \"" + ssid + "\" com o endereço " + printerIp + ". Costuma levar até 1 minuto.", 15, false, Ui.MUTED);
        status.setGravity(Gravity.CENTER);
        card.addView(status, Ui.spaced(this, 6));
        TextView timer = Ui.text(this, "Esperando há 0:00", 14, true, Ui.GREEN_DARK);
        timer.setGravity(Gravity.CENTER);
        card.addView(timer, Ui.spaced(this, 10));
        TextView hint = Ui.text(this, "Está demorando? Desligue a impressora da tomada e ligue de novo. Algumas só entram no Wi-Fi depois de reiniciar. "
                + "Este aparelho continua procurando.", 14, false, Ui.AMBER);
        hint.setGravity(Gravity.CENTER);
        hint.setVisibility(View.GONE);
        card.addView(hint, Ui.spaced(this, 10));
        content.addView(card, Ui.spaced(this, 16));
        Button stop = Ui.secondary(this, "Parar de esperar");
        content.addView(stop, Ui.spaced(this, 16));

        final int run = ++verifyRun;
        final boolean[] stopped = {false};
        final boolean[] rescanned = {false};
        stop.setOnClickListener(v -> { stopped[0] = true; verifyRun++; stepNotFound(); });

        new Thread(() -> {
            long start = System.currentTimeMillis();
            long until = start + 180_000;
            boolean found = false;
            while (!destroyed && !stopped[0] && run == verifyRun && System.currentTimeMillis() < until) {
                if (Printer.answers(this, printerIp, 2500)) { found = true; break; }
                long secs = (System.currentTimeMillis() - start) / 1000;
                if (secs >= 40 && !rescanned[0]) {
                    // busca nova para saber, no fim, se a rede da impressora ainda está no ar
                    rescanned[0] = true;
                    try { ((WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE)).startScan(); } catch (Exception ignored) { /* sem busca */ }
                }
                main.post(() -> {
                    if (destroyed || run != verifyRun) return;
                    timer.setText(String.format(Locale.ROOT, "Esperando há %d:%02d", secs / 60, secs % 60));
                    if (secs >= 45) hint.setVisibility(View.VISIBLE);
                });
                try { Thread.sleep(2500); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); break; }
            }
            if (destroyed || stopped[0] || run != verifyRun) return;
            if (!found) { main.post(() -> { if (!destroyed && run == verifyRun) stepNotFound(); }); return; }
            Printer.save(this, printerIp, Printer.DEFAULT_PORT);
            String testErr = null;
            try { Printer.send(this, printerIp, Printer.DEFAULT_PORT, Printer.testReceipt(printerIp, Printer.DEFAULT_PORT)); }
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
        String apName = chosenSsid.isEmpty() ? apPrefix : chosenSsid;
        if (printerApOnAir()) {
            card.addView(Ui.text(this, "A rede \"" + apName + "\" da impressora continua no ar: ela recebeu os dados, mas ainda não entrou no Wi-Fi \"" + ssid + "\".", 15, true, Ui.AMBER), Ui.spaced(this, 8));
        }
        card.addView(Ui.text(this, "Tente nesta ordem:\n"
                + "1. Desligue a impressora da tomada, ligue de novo e toque em Procurar de novo (espere até 1 minuto).\n"
                + "2. Confira a senha do Wi-Fi \"" + ssid + "\" e se a loja tem rede de 2,4 GHz (a impressora não usa 5 GHz).\n"
                + "3. Deixe a impressora mais perto do roteador.\n"
                + "4. Se a rede \"" + apName + "\" continuar aparecendo depois de reiniciar, a impressora está no modo AP (rede própria). "
                + "Segure o botão FEED ao ligar para imprimir o autoteste e troque para o modo STA, como diz o manual dela.\n\n"
                + "Para mudar o nome ou a senha do Wi-Fi, toque em Refazer.", 15, false, Ui.MUTED), Ui.spaced(this, 8));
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
