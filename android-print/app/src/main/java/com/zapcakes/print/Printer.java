package com.zapcakes.print;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Impressora térmica de rede (ESC/POS na porta 9100): configuração, envio, busca na rede e cupom de teste.
 * O cupom da venda chega pronto do PDV (bytes ESC/POS); aqui só entregamos na impressora.
 */
final class Printer {
    private static final String PREFS = "printer";
    static final int DEFAULT_PORT = 9100;
    private static final int CONNECT_TIMEOUT_MS = 4000;

    private Printer() {}

    // ---------------------------------------------------------------- configuração

    static String host(Context c) {
        return prefs(c).getString("host", "");
    }

    static int port(Context c) {
        return prefs(c).getInt("port", DEFAULT_PORT);
    }

    static void save(Context c, String host, int port) {
        prefs(c).edit().putString("host", host.trim()).putInt("port", port).apply();
    }

    static boolean configured(Context c) {
        return !host(c).isEmpty();
    }

    private static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // ---------------------------------------------------------------- envio

    /** Manda os bytes para a impressora. Tenta 2 vezes (a impressora Wi-Fi às vezes demora a aceitar). */
    static void send(Context c, String host, int port, byte[] data) throws IOException {
        IOException last = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            try (Socket socket = newSocket(c)) {
                socket.connect(new InetSocketAddress(host, port), CONNECT_TIMEOUT_MS);
                socket.setSoTimeout(CONNECT_TIMEOUT_MS);
                OutputStream out = socket.getOutputStream();
                out.write(data);
                out.flush();
                return;
            } catch (IOException e) {
                last = e;
                try { Thread.sleep(400); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
            }
        }
        throw last;
    }

    // ---------------------------------------------------------------- busca na rede

    /** Procura impressoras com a porta 9100 aberta na rede do aparelho (mesma faixa /24). */
    static List<String> scan(Context c) {
        String base = subnetBase(c);
        List<String> found = Collections.synchronizedList(new ArrayList<>());
        if (base == null) return found;
        // O módulo Wi-Fi da impressora demora a responder quando está ocioso: 1,5 s por endereço (em paralelo)
        // e uma segunda volta mais longa para a impressora já salva, que é a mais provável
        ExecutorService pool = Executors.newFixedThreadPool(64);
        for (int i = 1; i <= 254; i++) {
            final String ip = base + i;
            pool.execute(() -> {
                if (answers(c, ip, 1500)) found.add(ip);
            });
        }
        pool.shutdown();
        try { pool.awaitTermination(30, TimeUnit.SECONDS); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
        String saved = host(c);
        if (!saved.isEmpty() && saved.startsWith(base) && !found.contains(saved) && answers(c, saved, 4000)) found.add(saved);
        List<String> sorted = new ArrayList<>(found);
        sorted.sort((a, b) -> Integer.compare(lastOctet(a), lastOctet(b)));
        return sorted;
    }

    static boolean answers(Context c, String ip, int timeoutMs) {
        try (Socket s = newSocket(c)) {
            s.connect(new InetSocketAddress(ip, DEFAULT_PORT), timeoutMs);
            return true;
        } catch (IOException e) {
            return false; // nada nesse endereço
        }
    }

    /** "192.168.0." a partir do IP do aparelho na rede atual, ou null sem rede. */
    static String subnetBase(Context c) {
        String ip = deviceIp(c);
        if (ip == null) return null;
        return ip.substring(0, ip.lastIndexOf('.') + 1);
    }

    /** Rede Wi-Fi do aparelho (a da impressora), mesmo que os dados móveis estejam como rede principal. */
    static Network wifiNetwork(Context c) {
        ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return null;
        Network any = null;
        for (Network n : cm.getAllNetworks()) {
            android.net.NetworkCapabilities caps = cm.getNetworkCapabilities(n);
            if (caps == null || !caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)) continue;
            if (caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)) return n; // Wi-Fi da loja
            if (any == null) any = n;
        }
        return any;
    }

    /** Socket que sai pelo Wi-Fi (sem Wi-Fi, pela rede padrão). */
    static Socket newSocket(Context c) throws IOException {
        Network wifi = wifiNetwork(c);
        return wifi != null ? wifi.getSocketFactory().createSocket() : new Socket();
    }

    static String deviceIp(Context c) {
        ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return null;
        Network net = wifiNetwork(c);
        if (net == null) net = cm.getActiveNetwork();
        LinkProperties lp = net == null ? null : cm.getLinkProperties(net);
        if (lp == null) return null;
        for (LinkAddress la : lp.getLinkAddresses()) {
            InetAddress a = la.getAddress();
            if (a instanceof Inet4Address && !a.isLoopbackAddress()) return a.getHostAddress();
        }
        return null;
    }

    private static int lastOctet(String ip) {
        try { return Integer.parseInt(ip.substring(ip.lastIndexOf('.') + 1)); } catch (Exception e) { return 0; }
    }

    // ---------------------------------------------------------------- cupom de teste

    static byte[] testReceipt(String host, int port) {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        String now = new SimpleDateFormat("dd/MM/yyyy HH:mm:ss", new Locale("pt", "BR")).format(new Date());
        cmd(b, 0x1b, 0x40, 0x1b, 0x74, 3);                 // inicia + tabela PC860 (português)
        cmd(b, 0x1b, 0x61, 1, 0x1b, 0x45, 1, 0x1d, 0x21, 0x11); // centro, negrito, letra dupla
        text(b, "ZapCakes Print\n");
        cmd(b, 0x1b, 0x45, 0, 0x1d, 0x21, 0);
        text(b, "Teste de impressão\n");
        text(b, now + "\n");
        text(b, "------------------------------------------------\n");
        cmd(b, 0x1b, 0x61, 0);
        text(b, "Impressora: " + host + ":" + port + "\n");
        text(b, "Acentos: ÁÉÍÓÚ ÂÊÔ ÃÕ Ç áéíóú âêô ãõ ç\n");
        text(b, "------------------------------------------------\n");
        cmd(b, 0x1b, 0x61, 1);
        text(b, "Pronta para imprimir os cupons do PDV.\n");
        cmd(b, 0x1b, 0x64, 5, 0x1d, 0x56, 66, 0);         // avança e corta
        return b.toByteArray();
    }

    private static void cmd(ByteArrayOutputStream b, int... bytes) {
        for (int x : bytes) b.write(x);
    }

    // Página de código PC860: o que a impressora usa para acentos e ç
    private static final String CP860_CHARS = "ÇüéâãàÁçêÊèÍÔìÃÂÉÀÈôõòÚùÌÕÜ¢£Ù₧Óáíóúñ";
    private static void text(ByteArrayOutputStream b, String s) {
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch < 0x80) { b.write(ch); continue; }
            int idx = CP860_CHARS.indexOf(ch);
            b.write(idx >= 0 ? 0x80 + idx : '?');
        }
    }
}
