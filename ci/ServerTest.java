import com.family.partygames.GameServer;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;

/** Smoke test for GameServer, run in CI with plain javac/java (no Android needed). */
public class ServerTest {
    static String http(String method, String path, String body) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:18080" + path).openConnection();
        c.setRequestMethod(method);
        if (body != null) { c.setDoOutput(true); c.getOutputStream().write(body.getBytes(StandardCharsets.UTF_8)); }
        int code = c.getResponseCode();
        InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
        ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] b = new byte[4096];
        for (int n; (n = in.read(b)) > 0; ) bo.write(b, 0, n);
        return code + " " + bo.toString("UTF-8");
    }
    static void check(String got, String want) {
        if (!got.contains(want)) throw new AssertionError("expected [" + want + "] in [" + got + "]");
        System.out.println("ok: " + want);
    }
    public static void main(String[] a) throws Exception {
        Path www = Paths.get("app/src/main/assets/www");
        File board = File.createTempFile("board", ".json"); board.delete();
        GameServer s = new GameServer(18080, p -> Files.newInputStream(www.resolve(p.substring(1))), board);
        s.start();
        check(http("GET", "/", null), "200 <!doctype html>");
        check(http("GET", "/app.js", null), "200 'use strict'");
        check(http("GET", "/nope.js", null), "404");
        check(http("GET", "/../build.gradle", null), "404");
        check(http("GET", "/api/state?v=-1", null), "\"s\":null");
        check(http("POST", "/api/state", "{\"k\":1,\"name\":\"Ünï 🐙\"}"), "{\"v\":1}");
        check(http("GET", "/api/state?v=0", null), "\"s\":{\"k\":1,\"name\":\"Ünï 🐙\"}");
        check(http("GET", "/api/state?v=1", null), "200 {\"v\":1}");
        http("POST", "/api/action", "{\"t\":\"join\",\"name\":\"a\\\"b\"}");
        http("POST", "/api/action", "not json\n");
        check(http("GET", "/api/actions?after=0", null), "{\"last\":2,\"items\":[\"{\\\"t\\\":\\\"join\\\",\\\"name\\\":\\\"a\\\\\\\"b\\\"}\",\"not json\\u000a\"]}");
        check(http("GET", "/api/actions?after=2", null), "{\"last\":2,\"items\":[]}");
        check(http("GET", "/api/board", null), "200 null");
        http("POST", "/api/board", "{\"p\":{\"sam\":1}}");
        check(http("GET", "/api/board", null), "{\"p\":{\"sam\":1}}");
        check(http("POST", "/api/reset", ""), "ok");
        check(http("GET", "/api/actions?after=0", null), "{\"last\":0,\"items\":[]}");
        check(http("GET", "/api/info", null), "\"port\":18080");
        s.stop();
        System.out.println("ALL SERVER TESTS PASSED");
    }
}
