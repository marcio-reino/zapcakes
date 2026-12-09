package com.zapcakes.print;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.util.List;

/** Configuração do ZapCakes Print: IP/porta da impressora, busca na rede e cupom de teste. */
public class MainActivity extends Activity {
    private static final int GREEN = Color.parseColor("#16A34A");
    private static final int GRAY = Color.parseColor("#6B7280");

    private EditText hostField;
    private EditText portField;
    private TextView status;
    private LinearLayout foundList;
    private Button scanButton;
    private final Handler main = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setTitle("ZapCakes Print");

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(20);
        root.setPadding(pad, pad, pad, pad);

        root.addView(text("Recebe o cupom do PDV ZapCakes (Chrome) e manda direto para a impressora térmica da rede, sem janela de impressão.", 15, false, GRAY));

        root.addView(text("Impressora", 17, true, Color.BLACK), spaced(24));
        hostField = field("IP da impressora (ex.: 192.168.0.250)", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        hostField.setText(Printer.host(this));
        root.addView(hostField, spaced(8));
        portField = field("Porta", InputType.TYPE_CLASS_NUMBER);
        portField.setText(String.valueOf(Printer.port(this)));
        root.addView(portField, spaced(8));

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        Button save = button("Salvar", true);
        save.setOnClickListener(v -> save());
        Button test = button("Imprimir teste", false);
        test.setOnClickListener(v -> test());
        row.addView(save, weight());
        LinearLayout.LayoutParams lp = weight();
        lp.leftMargin = dp(10);
        row.addView(test, lp);
        root.addView(row, spaced(12));

        root.addView(text("Procurar na rede", 17, true, Color.BLACK), spaced(28));
        root.addView(text("Acha as impressoras térmicas ligadas no mesmo Wi-Fi deste aparelho (porta 9100). Toque numa delas para usar.", 14, false, GRAY), spaced(4));
        scanButton = button("Procurar impressoras", false);
        scanButton.setOnClickListener(v -> scan());
        root.addView(scanButton, spaced(10));
        foundList = new LinearLayout(this);
        foundList.setOrientation(LinearLayout.VERTICAL);
        root.addView(foundList, spaced(6));

        status = text("", 15, false, GRAY);
        root.addView(status, spaced(20));

        root.addView(text("No PDV", 17, true, Color.BLACK), spaced(28));
        root.addView(text("Abra o PDV no Chrome → Configurações → Impressora e cupom → escolha \"App ZapCakes Print\" e toque em Imprimir teste. Na primeira vez, se o Android perguntar, escolha ZapCakes Print e \"Sempre\".", 14, false, GRAY), spaced(4));

        ScrollView scroll = new ScrollView(this);
        scroll.addView(root);

        // Cabeçalho verde próprio (sem a barra de título do sistema): no Android 15 o app desenha
        // por baixo das barras do sistema, então o cabeçalho e o fim da tela respeitam essas medidas
        TextView header = text("ZapCakes Print", 22, true, Color.WHITE);
        header.setBackgroundColor(GREEN);
        TextView subtitle = text("Ponte de impressão do PDV", 14, false, Color.parseColor("#DCFCE7"));
        subtitle.setBackgroundColor(GREEN);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setBackgroundColor(Color.parseColor("#F9FAFB"));
        page.addView(header, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        page.addView(subtitle, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        page.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        final int side = dp(20);
        header.setPadding(side, dp(14), side, 0);
        subtitle.setPadding(side, dp(2), side, dp(14));
        page.setOnApplyWindowInsetsListener((v, insets) -> {
            int top;
            int bottom;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                top = bars.top;
                bottom = bars.bottom;
            } else {
                top = insets.getSystemWindowInsetTop();
                bottom = insets.getSystemWindowInsetBottom();
            }
            header.setPadding(side, top + dp(14), side, 0);
            scroll.setPadding(0, 0, 0, bottom);
            return insets;
        });
        setContentView(page);
        getWindow().setStatusBarColor(GREEN);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && getWindow().getInsetsController() != null) {
            // ícones da barra de status em branco sobre o verde
            getWindow().getInsetsController().setSystemBarsAppearance(0, WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
        }
        showDeviceNetwork();
    }

    private void showDeviceNetwork() {
        String ip = Printer.deviceIp(this);
        status.setText(ip == null ? "Este aparelho está sem rede." : "Este aparelho: " + ip);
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
        if (!save()) return;
        final String host = Printer.host(this);
        final int port = Printer.port(this);
        status.setText("Imprimindo teste em " + host + "…");
        new Thread(() -> {
            try {
                Printer.send(host, port, Printer.testReceipt(host, port));
                main.post(() -> status.setText("Teste enviado para " + host + ":" + port + ". Confira o papel."));
            } catch (Exception e) {
                main.post(() -> status.setText("Não imprimiu: " + PrintActivity.reason(e)));
            }
        }).start();
    }

    private void scan() {
        String base = Printer.subnetBase(this);
        if (base == null) { status.setText("Conecte o aparelho no Wi-Fi da loja para procurar."); return; }
        scanButton.setEnabled(false);
        foundList.removeAllViews();
        status.setText("Procurando em " + base + "1 a " + base + "254…");
        new Thread(() -> {
            List<String> found = Printer.scan(this);
            main.post(() -> {
                scanButton.setEnabled(true);
                if (found.isEmpty()) {
                    status.setText("Nenhuma impressora encontrada em " + base + "x. Confira se ela está ligada e no mesmo Wi-Fi.");
                    return;
                }
                status.setText(found.size() == 1 ? "1 impressora encontrada." : found.size() + " impressoras encontradas.");
                for (String ip : found) {
                    Button b = button(ip, false);
                    b.setOnClickListener(v -> {
                        hostField.setText(ip);
                        portField.setText(String.valueOf(Printer.DEFAULT_PORT));
                        save();
                    });
                    foundList.addView(b, spaced(6));
                }
            });
        }).start();
    }

    // ---------------------------------------------------------------- componentes

    private TextView text(String s, int sp, boolean bold, int color) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private EditText field(String hint, int type) {
        EditText e = new EditText(this);
        e.setHint(hint);
        e.setInputType(type);
        e.setSingleLine(true);
        e.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        return e;
    }

    private Button button(String label, boolean primary) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(10));
        if (primary) {
            bg.setColor(GREEN);
            b.setTextColor(Color.WHITE);
        } else {
            bg.setColor(Color.parseColor("#F3F4F6"));
            b.setTextColor(Color.parseColor("#111827"));
        }
        b.setBackground(bg);
        b.setGravity(Gravity.CENTER);
        b.setPadding(dp(12), dp(12), dp(12), dp(12));
        return b;
    }

    private LinearLayout.LayoutParams spaced(int topDp) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(topDp);
        return p;
    }

    private LinearLayout.LayoutParams weight() {
        return new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private void toast(String msg) {
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
    }
}
