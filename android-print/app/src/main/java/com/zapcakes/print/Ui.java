package com.zapcakes.print;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.os.Build;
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
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

/** Componentes de tela (sem bibliotecas): cabeçalho verde, cartões, campos, botões e indicador de etapas. */
final class Ui {
    static final int GREEN = Color.parseColor("#16A34A");
    static final int GREEN_DARK = Color.parseColor("#15803D");
    static final int GREEN_SOFT = Color.parseColor("#DCFCE7");
    static final int INK = Color.parseColor("#111827");
    static final int MUTED = Color.parseColor("#6B7280");
    static final int LINE = Color.parseColor("#E5E7EB");
    static final int PAGE = Color.parseColor("#F3F4F6");
    static final int RED = Color.parseColor("#DC2626");
    static final int AMBER = Color.parseColor("#B45309");

    private Ui() {}

    static int dp(Activity a, float v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, a.getResources().getDisplayMetrics());
    }

    /** Página com cabeçalho verde (respeitando as barras do sistema) e conteúdo rolável. Devolve o conteúdo. */
    static LinearLayout page(Activity a, String title, String subtitle) {
        LinearLayout page = new LinearLayout(a);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setBackgroundColor(PAGE);

        LinearLayout header = new LinearLayout(a);
        header.setOrientation(LinearLayout.VERTICAL);
        header.setBackgroundColor(GREEN);
        TextView t = text(a, title, 24, true, Color.WHITE);
        TextView s = text(a, subtitle, 14, false, GREEN_SOFT);
        header.addView(t);
        header.addView(s);
        page.addView(header, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        ScrollView scroll = new ScrollView(a);
        scroll.setFillViewport(true);
        LinearLayout content = new LinearLayout(a);
        content.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(a, 16);
        content.setPadding(pad, pad, pad, pad);
        scroll.addView(content);
        page.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        // Faixa verde atrás da barra de navegação do Android (no Android 15 o app desenha por baixo dela)
        View navBar = new View(a);
        navBar.setBackgroundColor(GREEN);
        page.addView(navBar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0));

        final int side = dp(a, 20);
        header.setPadding(side, dp(a, 16), side, dp(a, 18));
        page.setOnApplyWindowInsetsListener((v, insets) -> {
            int top;
            int nav;
            int ime;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
                top = bars.top;
                nav = bars.bottom;
                ime = insets.getInsets(WindowInsets.Type.ime()).bottom;
            } else {
                top = insets.getSystemWindowInsetTop();
                nav = insets.getSystemWindowInsetBottom();
                ime = 0;
            }
            header.setPadding(side, top + dp(a, 16), side, dp(a, 18));
            ViewGroup.LayoutParams lp = navBar.getLayoutParams();
            if (lp.height != nav) { lp.height = nav; navBar.setLayoutParams(lp); }
            // Teclado aberto: o conteúdo sobe o que passar da barra de navegação
            scroll.setPadding(0, 0, 0, Math.max(0, ime - nav));
            return insets;
        });
        a.setContentView(page);
        // Barras do sistema verdes com ícones brancos (até o Android 14 a cor vem daqui; no 15, das faixas verdes)
        a.getWindow().setStatusBarColor(GREEN);
        a.getWindow().setNavigationBarColor(GREEN);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) a.getWindow().setNavigationBarContrastEnforced(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && a.getWindow().getInsetsController() != null) {
            a.getWindow().getInsetsController().setSystemBarsAppearance(0,
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
        }
        return content;
    }

    static LinearLayout card(Activity a) {
        LinearLayout c = new LinearLayout(a);
        c.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.WHITE);
        bg.setCornerRadius(dp(a, 16));
        bg.setStroke(dp(a, 1), LINE);
        c.setBackground(bg);
        c.setElevation(dp(a, 1));
        int p = dp(a, 18);
        c.setPadding(p, p, p, p);
        return c;
    }

    static TextView text(Activity a, String s, int sp, boolean bold, int color) {
        TextView t = new TextView(a);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        t.setLineSpacing(0, 1.15f);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    static EditText field(Activity a, String hint, int type) {
        EditText e = new EditText(a);
        e.setHint(hint);
        e.setInputType(type);
        e.setSingleLine(true);
        e.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        e.setTextColor(INK);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.WHITE);
        bg.setCornerRadius(dp(a, 12));
        bg.setStroke(dp(a, 1), Color.parseColor("#D1D5DB"));
        e.setBackground(bg);
        int p = dp(a, 14);
        e.setPadding(p, p, p, p);
        return e;
    }

    static EditText passwordField(Activity a, String hint) {
        return field(a, hint, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
    }

    static TextView label(Activity a, String s) {
        TextView t = text(a, s, 14, true, INK);
        t.setPadding(0, dp(a, 14), 0, dp(a, 6));
        return t;
    }

    static Button primary(Activity a, String label) {
        return button(a, label, GREEN, Color.WHITE);
    }

    static Button secondary(Activity a, String label) {
        return button(a, label, Color.parseColor("#F3F4F6"), INK);
    }

    private static Button button(Activity a, String label, int bgColor, int fg) {
        Button b = new Button(a);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setTextColor(fg);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(bgColor);
        bg.setCornerRadius(dp(a, 14));
        b.setBackground(bg);
        b.setStateListAnimator(null);
        b.setGravity(Gravity.CENTER);
        int p = dp(a, 14);
        b.setPadding(p, p, p, p);
        return b;
    }

    /**
     * Pergunta antes de seguir, no visual do app (cartão branco arredondado): título, texto, "Cancelar" e o botão
     * de seguir em âmbar (é um aviso). Só roda go se tocar em seguir.
     */
    static void confirm(Activity a, String title, String message, String proceed, Runnable go) {
        if (a.isFinishing() || a.isDestroyed()) return;
        LinearLayout box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        int side = dp(a, 22);
        box.setPadding(side, dp(a, 20), side, dp(a, 4));
        box.addView(text(a, title, 19, true, INK));
        box.addView(text(a, message, 15, false, MUTED), spaced(a, 8));
        AlertDialog dialog = new AlertDialog.Builder(a)
                .setView(box)
                .setNegativeButton("Cancelar", null)
                .setPositiveButton(proceed, (d, which) -> go.run())
                .create();
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.WHITE);
        bg.setCornerRadius(dp(a, 16));
        if (dialog.getWindow() != null) dialog.getWindow().setBackgroundDrawable(new InsetDrawable(bg, dp(a, 24)));
        dialog.setOnShowListener(d -> {
            Button no = dialog.getButton(AlertDialog.BUTTON_NEGATIVE);
            Button yes = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            for (Button b : new Button[]{no, yes}) {
                if (b == null) continue;
                b.setAllCaps(false);
                b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
                b.setTypeface(Typeface.DEFAULT_BOLD);
            }
            if (no != null) no.setTextColor(GREEN_DARK);
            if (yes != null) yes.setTextColor(AMBER);
        });
        dialog.show();
    }

    static ProgressBar spinner(Activity a) {
        ProgressBar p = new ProgressBar(a);
        p.setIndeterminate(true);
        return p;
    }

    /** Indicador "Etapa 2 de 4" com bolinhas. */
    static View stepper(Activity a, int current, int total, String[] names) {
        LinearLayout box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        LinearLayout dots = new LinearLayout(a);
        dots.setOrientation(LinearLayout.HORIZONTAL);
        dots.setGravity(Gravity.CENTER_VERTICAL);
        for (int i = 1; i <= total; i++) {
            View d = new View(a);
            GradientDrawable g = new GradientDrawable();
            g.setCornerRadius(dp(a, 6));
            g.setColor(i <= current ? GREEN : LINE);
            d.setBackground(g);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(a, 6), 1f);
            if (i > 1) lp.leftMargin = dp(a, 6);
            dots.addView(d, lp);
        }
        box.addView(dots);
        TextView t = text(a, "Etapa " + current + " de " + total + " · " + names[current - 1], 13, true, GREEN_DARK);
        t.setPadding(0, dp(a, 10), 0, 0);
        box.addView(t);
        return box;
    }

    static LinearLayout.LayoutParams spaced(Activity a, int topDp) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(a, topDp);
        return p;
    }

    static LinearLayout row(Activity a) {
        LinearLayout r = new LinearLayout(a);
        r.setOrientation(LinearLayout.HORIZONTAL);
        return r;
    }

    static LinearLayout.LayoutParams weight(Activity a, int leftDp) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        p.leftMargin = dp(a, leftDp);
        return p;
    }
}
