package com.family.partygames;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Tiny offline HTTP server (pure Java, no Android imports so CI can test it with plain javac).
 * Serves the web game and relays state: the host page owns the rules, phones poll state and post actions.
 */
public class GameServer {
    public interface Assets { InputStream open(String path) throws IOException; }

    private static final int MAX_BODY = 1_000_000;
    private final int port;
    private final Assets assets;
    private final File boardFile;
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private ServerSocket socket;

    private String state = "null";
    private long version = 0;
    private final ArrayList<String> actions = new ArrayList<>();

    public GameServer(int port, Assets assets, File boardFile) {
        this.port = port; this.assets = assets; this.boardFile = boardFile;
    }

    /** Binds synchronously (so the WebView can load right after), then accepts on a background thread. */
    public void start() throws IOException {
        socket = new ServerSocket();
        socket.setReuseAddress(true);
        socket.bind(new InetSocketAddress(port));
        Thread t = new Thread(() -> {
            while (!socket.isClosed()) {
                try { final Socket s = socket.accept(); pool.execute(() -> handle(s)); }
                catch (IOException e) { /* closed or transient */ }
            }
        }, "game-server");
        t.setDaemon(true);
        t.start();
    }

    public void stop() { try { socket.close(); } catch (Exception ignored) {} pool.shutdownNow(); }

    private void handle(Socket s) {
        try (Socket sock = s) {
            sock.setSoTimeout(15000);
            InputStream in = new BufferedInputStream(sock.getInputStream());
            OutputStream out = new BufferedOutputStream(sock.getOutputStream());
            String line = readLine(in);
            if (line == null || line.isEmpty()) return;
            String[] parts = line.split(" ");
            if (parts.length < 2) return;
            String method = parts[0], target = parts[1];
            int len = 0;
            for (String h; (h = readLine(in)) != null && !h.isEmpty(); ) {
                int c = h.indexOf(':');
                if (c > 0 && h.substring(0, c).trim().equalsIgnoreCase("content-length")) {
                    try { len = Integer.parseInt(h.substring(c + 1).trim()); } catch (NumberFormatException e) { len = -1; }
                }
            }
            if (len < 0 || len > MAX_BODY) { send(out, 413, "text/plain", bytes("too big")); return; }
            byte[] body = new byte[len];
            for (int off = 0; off < len; ) { int n = in.read(body, off, len - off); if (n < 0) return; off += n; }
            String path = target, query = "";
            int q = target.indexOf('?');
            if (q >= 0) { path = target.substring(0, q); query = target.substring(q + 1); }
            route(method, path, query, new String(body, StandardCharsets.UTF_8), out);
            out.flush();
        } catch (Exception e) { /* client went away */ }
    }

    private void route(String method, String path, String query, String body, OutputStream out) throws IOException {
        boolean post = method.equals("POST");
        switch (path) {
            case "/api/state":
                if (post) { synchronized (this) { state = body; version++; json(out, "{\"v\":" + version + "}"); } return; }
                long v = param(query, "v");
                synchronized (this) { json(out, v == version ? "{\"v\":" + version + "}" : "{\"v\":" + version + ",\"s\":" + state + "}"); }
                return;
            case "/api/action":
                synchronized (this) { actions.add(body); }
                json(out, "{\"ok\":true}");
                return;
            case "/api/actions": {
                long after = Math.max(0, param(query, "after"));
                StringBuilder sb = new StringBuilder();
                synchronized (this) {
                    int n = actions.size();
                    sb.append("{\"last\":").append(n).append(",\"items\":[");
                    for (int i = (int) Math.min(after, n); i < n; i++) { if (sb.charAt(sb.length() - 1) != '[') sb.append(','); quote(sb, actions.get(i)); }
                }
                json(out, sb.append("]}").toString());
                return;
            }
            case "/api/reset":
                synchronized (this) { actions.clear(); state = "null"; version++; }
                json(out, "{\"ok\":true}");
                return;
            case "/api/board":
                if (post) { synchronized (this) { writeBoard(body); } json(out, "{\"ok\":true}"); return; }
                synchronized (this) { json(out, readBoard()); }
                return;
            case "/api/info":
                json(out, info());
                return;
            default:
                serveAsset(path, out);
        }
    }

    private void serveAsset(String path, OutputStream out) throws IOException {
        if (path.equals("/")) path = "/index.html";
        if (path.contains("..")) { send(out, 404, "text/plain", bytes("nope")); return; }
        byte[] data;
        try (InputStream in = assets.open(path)) { data = readAll(in); }
        catch (IOException e) { send(out, 404, "text/plain", bytes("not found")); return; }
        send(out, 200, mime(path), data);
    }

    private String readBoard() {
        if (!boardFile.exists()) return "null";
        try (InputStream in = new FileInputStream(boardFile)) { return new String(readAll(in), StandardCharsets.UTF_8); }
        catch (IOException e) { return "null"; }
    }

    private void writeBoard(String body) throws IOException {
        File tmp = new File(boardFile.getPath() + ".tmp");
        try (OutputStream o = new FileOutputStream(tmp)) { o.write(bytes(body)); }
        if (!tmp.renameTo(boardFile)) { boardFile.delete(); if (!tmp.renameTo(boardFile)) throw new IOException("rename failed"); }
    }

    /** Every non-loopback IPv4 address, so the host page can show the hotspot one in the QR code. */
    private String info() {
        StringBuilder sb = new StringBuilder("{\"port\":" + port + ",\"ips\":[");
        List<String[]> found = new ArrayList<>();
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (a instanceof Inet4Address && !a.isLoopbackAddress()) found.add(new String[]{ni.getName(), a.getHostAddress()});
                }
            }
        } catch (Exception ignored) {}
        // Hotspot interfaces first (ap0 / swlan0 / wlan1 / 192.168.43.x), then other Wi-Fi, then anything else (e.g. cellular).
        found.sort(Comparator.comparingInt(GameServer::rank));
        for (int i = 0; i < found.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append("{\"n\":"); quote(sb, found.get(i)[0]); sb.append(",\"ip\":"); quote(sb, found.get(i)[1]); sb.append('}');
        }
        return sb.append("]}").toString();
    }

    static int rank(String[] f) {
        String n = f[0].toLowerCase(Locale.ROOT), ip = f[1];
        if (n.startsWith("ap") || n.startsWith("swlan") || n.contains("softap") || ip.startsWith("192.168.43.")) return 0;
        if (n.matches("wlan[1-9].*")) return 1;
        if (n.startsWith("wlan") || n.startsWith("eth")) return 2;
        if (n.startsWith("rmnet") || n.startsWith("ccmni") || n.startsWith("tun") || n.startsWith("dummy")) return 4;
        return 3;
    }

    // ---- helpers ----
    private static long param(String query, String key) {
        for (String kv : query.split("&")) {
            if (kv.startsWith(key + "=")) { try { return Long.parseLong(kv.substring(key.length() + 1)); } catch (NumberFormatException e) { return -1; } }
        }
        return -1;
    }

    static void quote(StringBuilder sb, String s) {
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') sb.append('\\').append(c);
            else if (c < 0x20 || c == 0x2028 || c == 0x2029) sb.append(String.format("\\u%04x", (int) c));
            else sb.append(c);
        }
        sb.append('"');
    }

    private static String mime(String p) {
        if (p.endsWith(".html")) return "text/html; charset=utf-8";
        if (p.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (p.endsWith(".css")) return "text/css; charset=utf-8";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    private static void json(OutputStream out, String s) throws IOException { send(out, 200, "application/json; charset=utf-8", bytes(s)); }

    private static void send(OutputStream out, int code, String type, byte[] body) throws IOException {
        String reason = code == 200 ? "OK" : code == 404 ? "Not Found" : "Error";
        String head = "HTTP/1.1 " + code + " " + reason + "\r\nContent-Type: " + type + "\r\nContent-Length: " + body.length
                + "\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.ISO_8859_1));
        out.write(body);
    }

    private static byte[] bytes(String s) { return s.getBytes(StandardCharsets.UTF_8); }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        for (int n; (n = in.read(buf)) > 0; ) bo.write(buf, 0, n);
        return bo.toByteArray();
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        for (int c; (c = in.read()) != -1; ) {
            if (c == '\n') return bo.toString("ISO-8859-1").replace("\r", "");
            if (bo.size() > 8192) return null;
            bo.write(c);
        }
        return bo.size() == 0 ? null : bo.toString("ISO-8859-1");
    }
}
