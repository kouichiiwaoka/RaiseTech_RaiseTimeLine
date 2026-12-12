package jp.raisetech.raisetimeline.auth;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * テスト用の1台のブラウザ（画面）。画面と同じく、アクセストークンをメモリに持ってAuthorizationヘッダーで送り、
 * リフレッシュトークンのCookieはPathのとおり/api/auth/refreshにだけ送る。
 */
class Browser {

    private static final Pattern ACCESS_TOKEN = Pattern.compile("\"accessToken\":\"([^\"]+)\"");

    /** メモリに持つアクセストークン。登録・ログイン・refreshの応答で置き換わる。 */
    String accessToken;
    /** リフレッシュトークンのCookieの値。 */
    String refreshToken;

    private final HttpClient client = HttpClient.newHttpClient();
    private final int port;

    Browser(int port) {
        this.port = port;
    }

    /** 同じトークンを持つ別のブラウザ（ログアウト前のトークンを取っておく場合など）。 */
    Browser copy() {
        Browser b = new Browser(port);
        b.accessToken = accessToken;
        b.refreshToken = refreshToken;
        return b;
    }

    HttpResponse<String> get(String path) throws IOException, InterruptedException {
        return send(request(path).GET());
    }

    HttpResponse<String> post(String path, String json) throws IOException, InterruptedException {
        return send(request(path).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json, StandardCharsets.UTF_8)));
    }

    HttpResponse<String> refresh() throws IOException, InterruptedException {
        return post(AuthController.REFRESH_PATH, "{}");
    }

    HttpResponse<String> logout() throws IOException, InterruptedException {
        return post("/api/auth/logout", "{}");
    }

    /** 指定したAuthorizationヘッダーで送る（形の正しくないトークンを確かめる場合）。 */
    HttpResponse<String> getWithAuthorization(String path, String authorization) throws IOException, InterruptedException {
        return client.send(HttpRequest.newBuilder(uri(path)).header("Authorization", authorization).GET().build(),
                HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    }

    private URI uri(String path) {
        return URI.create("http://127.0.0.1:" + port + path);
    }

    private HttpRequest.Builder request(String path) {
        HttpRequest.Builder b = HttpRequest.newBuilder(uri(path));
        if (accessToken != null) {
            b.header("Authorization", "Bearer " + accessToken);
        }
        if (refreshToken != null && path.startsWith(AuthController.REFRESH_PATH)) {
            b.header("Cookie", AuthController.REFRESH_COOKIE + "=" + refreshToken);
        }
        return b;
    }

    private HttpResponse<String> send(HttpRequest.Builder b) throws IOException, InterruptedException {
        HttpResponse<String> res = client.send(b.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        Matcher m = ACCESS_TOKEN.matcher(res.body());
        if (res.statusCode() < 300 && m.find()) {
            accessToken = m.group(1);
        }
        String cookie = setCookie(res, AuthController.REFRESH_COOKIE);
        if (cookie != null) {
            String value = cookie.split(";", 2)[0].substring(AuthController.REFRESH_COOKIE.length() + 1);
            refreshToken = value.isEmpty() || cookie.contains("Max-Age=0") ? null : value;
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
