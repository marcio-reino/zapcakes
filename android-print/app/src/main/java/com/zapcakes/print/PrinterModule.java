package com.zapcakes.print;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.RouteInfo;
import android.util.Base64;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/**
 * Módulo Wi-Fi das térmicas POS-80 (família Hi-Flying): rede própria "Printer" com página de configuração em
 * 10.10.100.254 (login Basic admin/admin). A página salva com POST em save_action.html (formulário sys_fun_opt).
 * O HTTP do módulo é fora do padrão (ex.: "401 Unauthozied"), por isso a conversa é feita direto no socket.
 */
final class PrinterModule {
    static final String DEFAULT_AP_PREFIX = "Printer";
    static final String DEFAULT_MODULE_IP = "10.10.100.254";
    static final String DEFAULT_USER = "admin";
    static final String DEFAULT_PASS = "admin";

    private PrinterModule() {}

    /** Rede atual do aparelho (a da loja): IP, máscara, roteador e DNS. */
    static final class LanInfo {
        String deviceIp;
        int prefix;
        String gateway;
        String dns;

        String base() { return deviceIp.substring(0, deviceIp.lastIndexOf('.') + 1); }
        String mask() { return maskFromPrefix(prefix); }
    }

    static LanInfo lanInfo(Context c, Network net) {
        ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return null;
        if (net == null) net = cm.getActiveNetwork();
        LinkProperties lp = net == null ? null : cm.getLinkProperties(net);
        if (lp == null) return null;
        LanInfo info = new LanInfo();
        for (LinkAddress la : lp.getLinkAddresses()) {
            if (la.getAddress() instanceof Inet4Address) {
                info.deviceIp = la.getAddress().getHostAddress();
                info.prefix = la.getPrefixLength();
                break;
            }
        }
        if (info.deviceIp == null) return null;
        for (RouteInfo r : lp.getRoutes()) {
            InetAddress gw = r.getGateway();
            if (r.isDefaultRoute() && gw instanceof Inet4Address && !gw.isAnyLocalAddress()) {
                info.gateway = gw.getHostAddress();
                break;
            }
        }
        if (info.gateway == null) info.gateway = info.base() + "1";
        for (InetAddress d : lp.getDnsServers()) {
            if (d instanceof Inet4Address) { info.dns = d.getHostAddress(); break; }
        }
        if (info.dns == null) info.dns = info.gateway;
        return info;
    }

    static String maskFromPrefix(int prefix) {
        if (prefix <= 0 || prefix > 32) prefix = 24;
        long m = prefix == 0 ? 0 : (0xFFFFFFFFL << (32 - prefix)) & 0xFFFFFFFFL;
        return ((m >> 24) & 255) + "." + ((m >> 16) & 255) + "." + ((m >> 8) & 255) + "." + (m & 255);
    }

    /** Primeiro IP livre a partir do .250 para baixo (ninguém responde nele). */
    static String freeIp(LanInfo lan) {
        String base = lan.base();
        for (int last = 250; last >= 200; last--) {
            String ip = base + last;
            if (ip.equals(lan.deviceIp) || ip.equals(lan.gateway)) continue;
            if (!answers(ip)) return ip;
        }
        return base + "250";
    }

    private static boolean answers(String ip) {
        try {
            if (InetAddress.getByName(ip).isReachable(600)) return true;
        } catch (IOException ignored) {
            // segue para o teste por porta
        }
        int[] ports = {80, 9100, 443};
        for (int p : ports) {
            try (Socket s = new Socket()) {
                s.connect(new InetSocketAddress(ip, p), 300);
                return true;
            } catch (IOException ignored) {
                // porta fechada ou ninguém no endereço
            }
        }
        return false;
    }

    /** IP do módulo na rede "Printer" (o roteador dessa rede), ou o padrão 10.10.100.254. */
    static String moduleIp(Context c, Network printerNet) {
        LanInfo info = lanInfo(c, printerNet);
        return info != null && info.gateway != null ? info.gateway : DEFAULT_MODULE_IP;
    }

    // ---------------------------------------------------------------- HTTP no socket

    static final class Response {
        int status;
        String body;
    }

    private static Response request(Network net, String host, String method, String path, String user, String pass, String formBody) throws IOException {
        Socket s = net != null ? net.getSocketFactory().createSocket() : new Socket();
        try {
            s.connect(new InetSocketAddress(host, 80), 6000);
            s.setSoTimeout(8000);
            String auth = Base64.encodeToString((user + ":" + pass).getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
            StringBuilder req = new StringBuilder();
            req.append(method).append(' ').append(path).append(" HTTP/1.0\r\n");
            req.append("Host: ").append(host).append("\r\n");
            req.append("Authorization: Basic ").append(auth).append("\r\n");
            req.append("Connection: close\r\n");
            byte[] bodyBytes = formBody == null ? new byte[0] : formBody.getBytes(StandardCharsets.UTF_8);
            if (formBody != null) {
                req.append("Content-Type: application/x-www-form-urlencoded\r\n");
                req.append("Content-Length: ").append(bodyBytes.length).append("\r\n");
            }
            req.append("\r\n");
            OutputStream out = s.getOutputStream();
            out.write(req.toString().getBytes(StandardCharsets.ISO_8859_1));
            out.write(bodyBytes);
            out.flush();

            InputStream in = s.getInputStream();
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] chunk = new byte[2048];
            int n;
            try {
                while ((n = in.read(chunk)) > 0 && buf.size() < 200_000) buf.write(chunk, 0, n);
            } catch (IOException e) {
                // o módulo às vezes reinicia logo depois de salvar e corta a conexão: vale o que chegou
                if (buf.size() == 0) throw e;
            }
            String raw = buf.toString(StandardCharsets.ISO_8859_1.name());
            Response r = new Response();
            int sp = raw.indexOf(' ');
            try { r.status = Integer.parseInt(raw.substring(sp + 1, sp + 4)); } catch (Exception e) { r.status = 0; }
            int bodyAt = raw.indexOf("\r\n\r\n");
            r.body = bodyAt >= 0 ? raw.substring(bodyAt + 4) : "";
            return r;
        } finally {
            try { s.close(); } catch (IOException ignored) { /* nada */ }
        }
    }

    /** Confere se é o módulo conhecido e se o login funciona. Devolve null se ok, ou o motivo. */
    static String probe(Network net, String host, String user, String pass) {
        try {
            Response r = request(net, host, "GET", "/", user, pass, null);
            if (r.status == 401) return "A impressora recusou o login (" + user + "). Confira o usuário e a senha dela.";
            if (r.status != 200) return "A impressora respondeu de um jeito inesperado (" + r.status + ").";
            if (!r.body.contains("save_action") && !r.body.contains("sys_fun_opt")) return "Este modelo de impressora não é reconhecido pelo assistente. Configure pela página dela.";
            return null;
        } catch (IOException e) {
            return "Não consegui falar com a impressora em " + host + " (" + e.getMessage() + ").";
        }
    }

    /** Manda a impressora entrar no Wi-Fi da loja com IP fixo. Devolve null se ok, ou o motivo. */
    static String configure(Network net, String host, String user, String pass,
                            String ssid, String key, String ip, String mask, String gateway, String dns) {
        boolean open = key == null || key.isEmpty();
        String body = "wifi_ssid=" + enc(ssid)
                + "&wifi_key=" + enc(open ? "" : key)
                + "&EncType=" + (open ? "DISABLE" : "WPA2PSK")
                + "&EncAlgorithm=AES"
                + "&setting_dhcp=STATIC"
                + "&setting_ip=" + enc(ip)
                + "&setting_msk=" + enc(mask)
                + "&setting_gw=" + enc(gateway)
                + "&setting_dns=" + enc(dns);
        try {
            Response r = request(net, host, "POST", "/save_action.html", user, pass, body);
            if (r.status == 401) return "A impressora recusou o login ao salvar.";
            if (r.status != 0 && r.status >= 400) return "A impressora não aceitou a configuração (" + r.status + ").";
            return null;
        } catch (IOException e) {
            // Se ela reiniciou logo depois de receber, a conexão cai: confirmamos depois procurando na rede da loja
            String m = String.valueOf(e.getMessage());
            if (m.contains("reset") || m.contains("closed") || m.contains("EOF")) return null;
            return "Não consegui enviar a configuração (" + e.getMessage() + ").";
        }
    }

    private static String enc(String v) {
        try { return URLEncoder.encode(v == null ? "" : v, StandardCharsets.UTF_8.name()); } catch (Exception e) { return ""; }
    }
}
