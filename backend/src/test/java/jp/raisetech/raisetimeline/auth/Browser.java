package jp.raisetech.raisetimeline.auth;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * テスト用の1台のブラウザ。Cookieを持ち、CSRFトークン（XSRF-TOKEN）をヘッダーに付けて送る。
 * 実際のサーバーに送るため、Spring SessionのCookieとDBへの保存まで通して確かめられる。
 */
class Browser {

    final Map<String, String> cookies = new LinkedHashMap<>();
    private final HttpClient client = HttpClient.newHttpClient();
    private final int port;

    Browser(int port) {
        this.port = port;
    }

    /** 同じCookieを持つ別のブラウザ（ログアウト前のCookieを取っておく場合など）。 */
    Browser copy() {
        Browser b = new Browser(port);
        b.cookies.putAll(cookies);
        return b;
    }

    HttpResponse<String> get(String path) throws IOException, InterruptedException {
        return send(request(path).GET());
    }

    /** XSRF-TOKENのCookieがあれば、その値をX-XSRF-TOKENに付けて送る。 */
    HttpResponse<String> post(String path, String json) throws IOException, InterruptedException {
        HttpRequest.Builder b = jsonRequest(path, json);
        String token = cookies.get("XSRF-TOKEN");
        if (token != null) {
            b.header("X-XSRF-TOKEN", token);
        }
        return send(b);
    }

    HttpResponse<String> postWithToken(String path, String json, String token) throws IOException, InterruptedException {
        return send(jsonRequest(path, json).header("X-XSRF-TOKEN", token));
    }

    HttpResponse<String> postWithoutToken(String path, String json) throws IOException, InterruptedException {
        return send(jsonRequest(path, json));
    }

    /** CSRFトークンを受け取ってから送る。 */
    HttpResponse<String> postWithCsrf(String path, String json) throws IOException, InterruptedException {
        get("/api/auth/csrf");
        return post(path, json);
    }

    private HttpRequest.Builder jsonRequest(String path, String json) {
        return request(path).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json, StandardCharsets.UTF_8));
    }

    private HttpRequest.Builder request(String path) {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path));
        if (!cookies.isEmpty()) {
            b.header("Cookie", cookies.entrySet().stream().map(e -> e.getKey() + "=" + e.getValue())
                    .collect(Collectors.joining("; ")));
        }
        return b;
    }

    private HttpResponse<String> send(HttpRequest.Builder b) throws IOException, InterruptedException {
        HttpResponse<String> res = client.send(b.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        for (String header : setCookies(res)) {
            String pair = header.split(";", 2)[0];
            int eq = pair.indexOf('=');
            String name = pair.substring(0, eq).trim();
            String value = pair.substring(eq + 1).trim();
            if (value.isEmpty() || header.toLowerCase().contains("max-age=0")) {
                cookies.remove(name);
            } else {
                cookies.put(name, value);
            }
        }
        return res;
    }

    static List<String> setCookies(HttpResponse<?> res) {
        return res.headers().allValues("Set-Cookie");
    }

    /** 指定した名前のSet-Cookieの行。無ければnull。 */
    static String setCookie(HttpResponse<?> res, String name) {
        return setCookies(res).stream().filter(h -> h.startsWith(name + "=")).findFirst().orElse(null);
    }
}
