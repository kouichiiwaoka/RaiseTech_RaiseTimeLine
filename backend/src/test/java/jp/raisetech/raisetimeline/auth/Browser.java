package jp.raisetech.raisetimeline.auth;

import java.io.ByteArrayOutputStream;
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
public class Browser {

    private static final Pattern ACCESS_TOKEN = Pattern.compile("\"accessToken\":\"([^\"]+)\"");

    /** メモリに持つアクセストークン。登録・ログイン・refreshの応答で置き換わる。 */
    String accessToken;
    /** リフレッシュトークンのCookieの値。 */
    String refreshToken;

    private final HttpClient client = HttpClient.newHttpClient();
    private final int port;

    public Browser(int port) {
        this.port = port;
    }

    /** multipart/form-dataの1つの部品。filenameがnullなら文字の項目。 */
    public record Part(String name, String filename, String contentType, byte[] content) {

        public static Part text(String name, String value) {
            return new Part(name, null, null, value.getBytes(StandardCharsets.UTF_8));
        }
    }

    /** multipart/form-dataで送る（投稿の作成）。 */
    public HttpResponse<String> postMultipart(String path, List<Part> parts) throws IOException, InterruptedException {
        String boundary = "testboundary" + System.nanoTime();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (Part p : parts) {
            StringBuilder head = new StringBuilder("--").append(boundary)
                    .append("\r\nContent-Disposition: form-data; name=\"").append(p.name()).append('"');
            if (p.filename() != null) {
                head.append("; filename=\"").append(p.filename()).append('"');
            }
            if (p.contentType() != null) {
                head.append("\r\nContent-Type: ").append(p.contentType());
            }
            head.append("\r\n\r\n");
            out.write(head.toString().getBytes(StandardCharsets.UTF_8));
            out.write(p.content());
            out.write("\r\n".getBytes(StandardCharsets.UTF_8));
        }
        out.write(("--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        return send(request(path).header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .POST(HttpRequest.BodyPublishers.ofByteArray(out.toByteArray())));
    }

    /** Content-Typeと本文をそのまま送る（壊れたリクエストを確かめる場合）。 */
    public HttpResponse<String> postRaw(String path, String contentType, String body) throws IOException, InterruptedException {
        return send(request(path).header("Content-Type", contentType)
                .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8)));
    }

    /** 本文の無いPUT（いいねを付ける場合など）。 */
    public HttpResponse<String> put(String path) throws IOException, InterruptedException {
        return send(request(path).PUT(HttpRequest.BodyPublishers.noBody()));
    }

    /** JSONの本文を付けたPUT（プロフィールの変更）。 */
    public HttpResponse<String> putJson(String path, String json) throws IOException, InterruptedException {
        return send(request(path).header("Content-Type", "application/json")
                .PUT(HttpRequest.BodyPublishers.ofString(json, StandardCharsets.UTF_8)));
    }

    public HttpResponse<String> delete(String path) throws IOException, InterruptedException {
        return send(request(path).DELETE());
    }

    /** 同じトークンを持つ別のブラウザ（ログアウト前のトークンを取っておく場合など）。 */
    public Browser copy() {
        Browser b = new Browser(port);
        b.accessToken = accessToken;
        b.refreshToken = refreshToken;
        return b;
    }

    public String accessToken() {
        return accessToken;
    }

    public String refreshToken() {
        return refreshToken;
    }

    public HttpResponse<String> get(String path) throws IOException, InterruptedException {
        return send(request(path).GET());
    }

    /** 画像など、本文をバイトのまま受け取る。 */
    public HttpResponse<byte[]> getBytes(String path) throws IOException, InterruptedException {
        return client.send(request(path).GET().build(), HttpResponse.BodyHandlers.ofByteArray());
    }

    public HttpResponse<String> post(String path, String json) throws IOException, InterruptedException {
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
