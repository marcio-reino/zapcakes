package com.zapcakes.print;

import android.app.Activity;
import android.content.Intent;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.List;

/** Tela inicial do ZapCakes Print: impressora atual (com status), assistente para impressora nova e ajuste manual. */
public class MainActivity extends Activity {
    private final Handler main = new Handler(Looper.getMainLooper());

    private TextView printerName;
    private TextView printerStatus;
    private TextView statusDot;
    private TextView message;
    private EditText hostField;
    private EditText portField;
    private LinearLayout foundList;
    private Button scanButton;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        LinearLayout content = Ui.page(this, "ZapCakes Print", "Driver de impressão do PDV");

        // ---- Impressora atual
        LinearLayout current = Ui.card(this);
        current.addView(Ui.text(this, "IMPRESSORA", 12, true, Ui.MUTED));
        LinearLayout nameRow = Ui.row(this);
        statusDot = Ui.text(this, "●", 18, true, Ui.LINE);
        printerName = Ui.text(this, "", 20, true, Ui.INK);
        printerName.setPadding(Ui.dp(this, 8), 0, 0, 0);
        nameRow.addView(statusDot);
        nameRow.addView(printerName);
        current.addView(nameRow, Ui.spaced(this, 6));
        printerStatus = Ui.text(this, "", 14, false, Ui.MUTED);
        current.addView(printerStatus, Ui.spaced(this, 2));
        LinearLayout actions = Ui.row(this);
        Button test = Ui.primary(this, "Imprimir teste");
        test.setOnClickListener(v -> test());
        scanButton = Ui.secondary(this, "Procurar");
        scanButton.setOnClickListener(v -> scan());
        actions.addView(test, Ui.weight(this, 0));
        actions.addView(scanButton, Ui.weight(this, 10));
        current.addView(actions, Ui.spaced(this, 14));
        foundList = new LinearLayout(this);
        foundList.setOrientation(LinearLayout.VERTICAL);
        current.addView(foundList);
        message = Ui.text(this, "", 14, false, Ui.MUTED);
        message.setVisibility(android.view.View.GONE); // só aparece quando tem algo a dizer
        current.addView(message, Ui.spaced(this, 10));
        content.addView(current);

        // ---- Impressora nova (assistente)
        LinearLayout wizard = Ui.card(this);
        GradientDrawable soft = new GradientDrawable();
        soft.setColor(Ui.GREEN_SOFT);
        soft.setCornerRadius(Ui.dp(this, 16));
        wizard.setBackground(soft);
        wizard.addView(Ui.text(this, "Impressora nova?", 18, true, Ui.GREEN_DARK));
        wizard.addView(Ui.text(this, "O assistente liga a impressora de fábrica no Wi-Fi da loja, sem abrir a página dela.", 15, false, Ui.INK), Ui.spaced(this, 4));
        Button start = Ui.primary(this, "Configurar impressora nova");
        start.setOnClickListener(v -> startActivity(new Intent(this, WizardActivity.class)));
        wizard.addView(start, Ui.spaced(this, 12));
        content.addView(wizard, Ui.spaced(this, 14));

        // ---- Ajuste manual
        LinearLayout manual = Ui.card(this);
        manual.addView(Ui.text(this, "Ajuste manual", 18, true, Ui.INK));
        manual.addView(Ui.label(this, "IP da impressora"));
        hostField = Ui.field(this, "Ex.: 192.168.0.250", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        manual.addView(hostField);
        manual.addView(Ui.label(this, "Porta"));
        portField = Ui.field(this, "9100", InputType.TYPE_CLASS_NUMBER);
        manual.addView(portField);
        Button save = Ui.secondary(this, "Salvar");
        save.setOnClickListener(v -> { if (save()) refresh(); });
        manual.addView(save, Ui.spaced(this, 14));
        content.addView(manual, Ui.spaced(this, 14));

        String ip = Printer.deviceIp(this);
        TextView device = Ui.text(this, ip == null ? "Este aparelho está sem rede." : "Este aparelho: " + ip, 13, false, Ui.MUTED);
        device.setPadding(Ui.dp(this, 4), 0, 0, 0);
        content.addView(device, Ui.spaced(this, 14));
    }

    @Override
    protected void onResume() {
        super.onResume();
        hostField.setText(Printer.host(this));
        portField.setText(String.valueOf(Printer.port(this)));
        refresh();
    }

    /** Mostra a impressora salva e confere se ela responde na rede. */
    private void refresh() {
        String host = Printer.host(this);
        int port = Printer.port(this);
        if (host.isEmpty()) {
            printerName.setText("Nenhuma impressora");
            printerStatus.setText("Use o assistente (impressora nova) ou Procurar na rede.");
            statusDot.setTextColor(Ui.LINE);
            return;
        }
        printerName.setText(host);
        printerStatus.setText("Conferindo…");
        statusDot.setTextColor(Ui.LINE);
        new Thread(() -> {
            boolean ok;
            try (Socket s = new Socket()) {
                s.connect(new InetSocketAddress(host, port), 2500);
                ok = true;
            } catch (IOException e) {
                ok = false;
            }
            final boolean online = ok;
            main.post(() -> {
                statusDot.setTextColor(online ? Ui.GREEN : Ui.RED);
                printerStatus.setText(online ? "Online · porta " + port + " · pronta para os cupons do PDV" : "Sem resposta · confira se está ligada e no mesmo Wi-Fi");
            });
        }).start();
    }

    private boolean save() {
        String host = hostField.getText().toString().trim();
        int port;
        try { port = Integer.parseInt(portField.getText().toString().trim()); } catch (NumberFormatException e) { port = Printer.DEFAULT_PORT; }
        if (host.isEmpty()) { toast("Informe o IP da impressora"); return false; }
        if (port < 1 || port > 65535) { toast("Porta inválida"); return false; }
        Printer.save(this, host, port);
        portField.setText(String.valueOf(port));
        toast("Impressora salva");
        return true;
    }

    private void test() {
        final String host = Printer.host(this);
        final int port = Printer.port(this);
        if (host.isEmpty()) { show("Escolha a impressora primeiro."); return; }
        message.setTextColor(Ui.MUTED);
        show("Imprimindo teste em " + host + "…");
        new Thread(() -> {
            try {
                Printer.send(host, port, Printer.testReceipt(host, port));
                main.post(() -> { message.setTextColor(Ui.GREEN_DARK); show("Teste enviado. Confira o papel."); });
            } catch (Exception e) {
                main.post(() -> { message.setTextColor(Ui.RED); show("Não imprimiu: " + PrintActivity.reason(e)); });
            }
        }).start();
    }

    private void scan() {
        String base = Printer.subnetBase(this);
        if (base == null) { show("Conecte o aparelho no Wi-Fi da loja para procurar."); return; }
        scanButton.setEnabled(false);
        foundList.removeAllViews();
        message.setTextColor(Ui.MUTED);
        show("Procurando impressoras em " + base + "x…");
        new Thread(() -> {
            List<String> found = Printer.scan(this);
            main.post(() -> {
                scanButton.setEnabled(true);
                if (found.isEmpty()) {
                    show("Nenhuma impressora encontrada. Se ela é nova, use o assistente.");
                    return;
                }
                show(found.size() == 1 ? "Toque na impressora para usar:" : "Toque numa delas para usar:");
                for (String ip : found) {
                    Button b = Ui.secondary(this, ip + "  ·  usar esta");
                    b.setOnClickListener(v -> {
                        Printer.save(this, ip, Printer.DEFAULT_PORT);
                        hostField.setText(ip);
                        portField.setText(String.valueOf(Printer.DEFAULT_PORT));
                        foundList.removeAllViews();
                        toast("Impressora salva");
                        refresh();
                    });
                    foundList.addView(b, Ui.spaced(this, 8));
                }
            });
        }).start();
    }

    private void show(String msg) {
        message.setVisibility(msg.isEmpty() ? android.view.View.GONE : android.view.View.VISIBLE);
        message.setText(msg);
    }

    private void toast(String msg) {
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
    }
}
