package jp.raisetech.raisetimeline.logging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;

import jakarta.servlet.Filter;
import jakarta.servlet.http.HttpServletRequest;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.net.Socket;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.OffsetDateTime;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import jp.raisetech.raisetimeline.auth.AuthService;
import jp.raisetech.raisetimeline.auth.Browser;
import jp.raisetech.raisetimeline.auth.LoginRequest;
import jp.raisetech.raisetimeline.auth.SignupRequest;
import jp.raisetech.raisetimeline.image.TestImages;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * ログのファイルに出るJSONを、実際のサーバーに送って確かめる（docs/design/monitoring-design.md「ログの設計」）。
 * ファイルはほかのテストと共用のため、応答のX-Request-Idか、テストを始めた位置で行を選ぶ。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"server.address=127.0.0.1", "app.signup.invite-code=" + StructuredLogApiTest.INVITE_CODE})
@Import({TestcontainersConfiguration.class, StructuredLogApiTest.BrokenFilterConfig.class,
        StructuredLogApiTest.JsonController.class, StructuredLogApiTest.DbFailureController.class})
class StructuredLogApiTest {

    static final String PASSWORD = "Secret_pass_77";
    static final String INVITE_CODE = "LogInviteCode123";

    /** コントローラーに届く前に壊れるフィルター。テストのヘッダーが付いたときだけ動く。 */
    @TestConfiguration(proxyBeanMethods = false)
    static class BrokenFilterConfig {

        @Bean
        Filter brokenFilter() {
            return (req, res, chain) -> {
                if (((HttpServletRequest) req).getHeader("Authorization") != null
                        && ((HttpServletRequest) req).getRequestURI().equals("/api/posts/987654321")) {
                    throw new IllegalStateException("フィルターの故障");
                }
                chain.doFilter(req, res);
            };
        }
    }

    /**
     * 本物のAPIのJSONは通信の緩衝に収まり、送る途中で切れないため、大きさと待ち時間を選べるJSONを返す。
     * JSONに変えて送る処理は、本物のコントローラーと同じSpringのものを通る。
     */
    @RestController
    static class JsonController {

        @GetMapping("/api/test/json")
        List<String> json(@RequestParam int megabytes, @RequestParam long waitMillis) throws InterruptedException {
            Thread.sleep(waitMillis);
            return Collections.nCopies(megabytes, "x".repeat(1024 * 1024));
        }
    }

    /** NULは入力検証が断り、本物のAPIからはDBまで届かない。入力検証を通さずにサービスへ渡し、DBの例外を起こす。 */
    @RestController
    static class DbFailureController {

        @Autowired
        AuthService auth;

        @GetMapping("/api/test/db-failure/signup")
        void signup() {
            auth.signup(new SignupRequest("zzdb@example.com", "zzpass_77", "zzdb", "zz\u0000name", INVITE_CODE));
        }

        @GetMapping("/api/test/db-failure/login")
        void login() {
            auth.authenticate(new LoginRequest("zz\u0000mail", "zzpass_77"));
        }
    }

    @LocalServerPort
    int port;

    @Value("${logging.file.name}")
    Path file;

    @Value("${app.images.local-dir}")
    Path imageDir;

    @Autowired
    JsonMapper json;

    @Autowired
    JdbcTemplate jdbc;

    long start;

    @BeforeEach
    void markStart() throws Exception {
        start = Files.exists(file) ? Files.size(file) : 0;
    }

    String written() throws Exception {
        byte[] all = Files.readAllBytes(file);
        // 始めた位置より短ければ、日付が変わって新しいファイルに分かれている。新しい方を先頭から読む
        int from = all.length < start ? 0 : (int) start;
        return new String(all, from, all.length - from, StandardCharsets.UTF_8);
    }

    /** 応答の番号の付いた行。完了の行は応答の後に書かれることがあるため、出るまで待つ。 */
    List<JsonNode> linesOf(HttpResponse<String> res) throws Exception {
        return linesWith(res.headers().firstValue("X-Request-Id").orElseThrow());
    }

    JsonNode completedWith(String id) throws Exception {
        return linesWith(id).getLast();
    }

    List<JsonNode> linesWith(String id) throws Exception {
        for (int i = 0; i < 100; i++) {
            List<JsonNode> lines = written().lines().filter(l -> l.contains(id)).map(json::readTree).toList();
            if (!lines.isEmpty() && "request_completed".equals(lines.getLast().path("event").asString(""))) {
                return lines;
            }
            Thread.sleep(50);
        }
        throw new AssertionError("完了の行が出ていません: " + id);
    }

    JsonNode completed(HttpResponse<String> res) throws Exception {
        return linesOf(res).getLast();
    }

    Browser signup(String handle) throws Exception {
        Browser b = new Browser(port);
        assertThat(signup(b, handle).statusCode()).isEqualTo(201);
        return b;
    }

    static HttpResponse<String> signup(Browser b, String handle) throws Exception {
        return signup(b, handle, INVITE_CODE);
    }

    static HttpResponse<String> signup(Browser b, String handle, String inviteCode) throws Exception {
        return b.post("/api/auth/signup", "{\"email\":\"" + handle + "@example.com\",\"password\":\"" + PASSWORD
                + "\",\"handle\":\"" + handle + "\",\"displayName\":\"x\",\"inviteCode\":\"" + inviteCode + "\"}");
    }

    static HttpResponse<String> login(Browser b, String handle, String password) throws Exception {
        return b.post("/api/auth/login", "{\"email\":\"" + handle + "@example.com\",\"password\":\"" + password + "\"}");
    }

    @Test
    void ログイン中のリクエストは型のパスと数値とユーザーの番号を1行のJSONで残す() throws Exception {
        Browser b = signup("log_ok");
        long userId = jdbc.queryForObject("SELECT id FROM users WHERE handle = 'log_ok'", Long.class);

        JsonNode line = completed(b.get("/api/users/log_ok"));

        assertThat(OffsetDateTime.parse(line.get("@timestamp").asString())).isNotNull();
        assertThat(line.get("level").asString()).isEqualTo("INFO");
        assertThat(line.get("message").asString()).isEqualTo("リクエストを処理しました");
        assertThat(line.get("logger_name").asString()).isEqualTo(RequestLogFilter.class.getName());
        assertThat(line.get("user_id").asString()).isEqualTo(Long.toString(userId));
        assertThat(line.get("method").asString()).isEqualTo("GET");
        assertThat(line.get("path").asString()).isEqualTo("/api/users/{handle}");
        assertThat(line.get("status").isNumber()).isTrue();
        assertThat(line.get("status").asInt()).isEqualTo(200);
        assertThat(line.get("duration_ms").isNumber()).isTrue();
    }

    @Test
    void 認証で断ったリクエストも残しユーザーの番号とパスは書かない() throws Exception {
        JsonNode line = completed(new Browser(port).get("/api/users/log_nobody"));

        assertThat(line.get("status").asInt()).isEqualTo(401);
        assertThat(line.has("user_id")).isFalse();
        assertThat(line.has("path")).isFalse();
    }

    @Test
    void 存在しないパスと検索の文字をログに書かない() throws Exception {
        Browser b = signup("log_path");

        JsonNode missing = completed(b.get("/api/no-such/zzrawpath"));
        assertThat(missing.get("status").asInt()).isEqualTo(404);
        assertThat(missing.has("path")).isFalse();
        JsonNode search = completed(b.get("/api/users?handlePrefix=zzsearchword"));
        assertThat(search.get("status").asInt()).isEqualTo(200);
        assertThat(search.get("path").asString()).isEqualTo("/api/users");
        assertThat(written()).doesNotContain("zzrawpath", "zzsearchword");
    }

    @Test
    void 大きすぎる画像の413も残す() throws Exception {
        Browser b = signup("log_large");
        HttpResponse<String> res = b.postMultipart("/api/posts",
                List.of(new Browser.Part("images", "a.png", "image/png", new byte[5 * 1024 * 1024 + 1])));

        assertThat(res.statusCode()).isEqualTo(413);
        assertThat(completed(res).get("status").asInt()).isEqualTo(413);
    }

    @Test
    void コントローラーに届く前の故障は共通の形の500を返し同じ番号でERRORを残す() throws Exception {
        Browser b = signup("log_broken");
        HttpResponse<String> res = b.get("/api/posts/987654321");

        assertThat(res.statusCode()).isEqualTo(500);
        assertThat(res.body()).isEqualTo("{\"message\":\"サーバーでエラーが起きました\",\"errors\":[]}");
        assertThat(res.headers().allValues("X-Request-Id")).hasSize(1);
        List<JsonNode> lines = linesOf(res);
        assertThat(lines).extracting(l -> l.get("level").asString()).containsExactly("ERROR", "INFO");
        assertThat(lines.getFirst().get("stack_trace").asString()).contains("フィルターの故障");
        assertThat(lines.getLast().get("status").asInt()).isEqualTo(500);
        // Tomcatが番号の無いERRORを重ねて出さない
        assertThat(written().lines().filter(l -> l.contains("フィルターの故障"))).hasSize(1);
    }

    @Test
    void 断ったログインを記録し招待コードとメールアドレスを書かない() throws Exception {
        signup("log_block");
        assertThat(signup(new Browser(port), "log_block2", "WrongInviteCode9").statusCode()).isEqualTo(400);
        for (int i = 0; i < 5; i++) {
            assertThat(login(new Browser(port), "log_block", "wrong_pass").statusCode()).isEqualTo(401);
        }
        HttpResponse<String> blocked = login(new Browser(port), "log_block", PASSWORD);

        assertThat(blocked.statusCode()).isEqualTo(429);
        assertThat(linesOf(blocked)).extracting(l -> l.get("event").asString())
                .containsExactly("login_blocked", "request_completed");
        assertThat(written()).doesNotContain(INVITE_CODE, "WrongInviteCode9", "log_block@example.com", "log_block2",
                PASSWORD, "wrong_pass");
    }

    @Test
    void 登録とログインとトークンの作り直しで秘密の情報とメールアドレスを書かない() throws Exception {
        Browser b = signup("log_secret");
        Browser old = b.copy();
        String oldRefresh = old.refreshToken();
        assertThat(signup(new Browser(port), "log_secret").statusCode()).isEqualTo(409);
        assertThat(login(new Browser(port), "log_secret", PASSWORD).statusCode()).isEqualTo(200);
        HttpResponse<String> failed = login(new Browser(port), "log_secret", PASSWORD + "x");
        assertThat(failed.statusCode()).isEqualTo(401);
        assertThat(b.post("/api/auth/refresh", "{}").statusCode()).isEqualTo(200);
        String newRefresh = b.refreshToken();
        HttpResponse<String> reused = old.post("/api/auth/refresh", "{}");
        assertThat(reused.statusCode()).isEqualTo(401);

        assertThat(linesOf(failed)).extracting(l -> l.get("event").asString())
                .containsExactly("login_failed", "request_completed");
        JsonNode warn = linesOf(reused).getFirst();
        assertThat(warn.get("event").asString()).isEqualTo("refresh_token_reused");
        assertThat(warn.get("level").asString()).isEqualTo("WARN");
        assertThat(warn.get("user_id").asString()).isNotEmpty();
        assertThat(written()).doesNotContain(PASSWORD, "$2a$", "log_secret@example.com",
                old.accessToken(), b.accessToken(), oldRefresh, newRefresh);
    }

    /** 1回のリクエストをそのままの文字で送り、応答の最初の行を返す。HttpClientは不正なリクエストを送れないため。 */
    String sendRaw(String text) throws Exception {
        return exchangeRaw(text).lines().findFirst().orElse("");
    }

    /** sendRawと同じで、応答の全体を返す。 */
    String exchangeRaw(String text) throws Exception {
        try (Socket socket = new Socket("127.0.0.1", port)) {
            socket.setSoTimeout(5000);
            socket.getOutputStream().write(text.getBytes(StandardCharsets.ISO_8859_1));
            socket.getOutputStream().flush();
            return new String(socket.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    /** 指定したAcceptで送る。tokenとjsonは、nullなら付けない。 */
    String exchange(String requestLine, String token, String accept, String json) throws Exception {
        return exchangeRaw(requestLine + " HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\nAccept: " + accept + "\r\n"
                + (token == null ? "" : "Authorization: Bearer " + token + "\r\n")
                + (json == null ? "\r\n" : "Content-Type: application/json\r\nContent-Length: " + json.length() + "\r\n\r\n" + json));
    }

    /** 応答が状態コードと共通の形の本文を持ち、markStartの後のログに、送った値（zzを含む）と余分な記録が無いことを確かめる。 */
    void assertRefusedQuietly(String response, int status, String message) throws Exception {
        assertThat(response).startsWith("HTTP/1.1 " + status).contains("{\"message\":\"" + message + "\"");
        String id = response.lines().filter(l -> l.startsWith("X-Request-Id: ")).findFirst().orElseThrow().substring(14);
        JsonNode line = completedWith(id);
        assertThat(line.get("status").asInt()).isEqualTo(status);
        assertThat(written()).doesNotContain("zz", "\"level\":\"ERROR\"", "\"level\":\"WARN\"");
    }

    @Test
    void Tomcatが読めないURLとヘッダーとCookieの値をログに書かない() throws Exception {
        String end = "Host: 127.0.0.1\r\nConnection: close\r\n\r\n";
        assertThat(sendRaw("GET /api/users?q=zzraw1<> HTTP/1.1\r\n" + end)).contains("400");
        sendRaw("GET /api/users?q=zzraw2%zz HTTP/1.1\r\n" + end);
        sendRaw("GET /api/auth/refresh HTTP/1.1\r\nCookie: refresh_token=\"zzraw3; a=\u0001zzraw3\r\n" + end);
        sendRaw("GET /api/health HTTP/1.1\r\nCookie: refresh_token=zzraw4\u00e9\"; =zzraw4\r\n" + end);
        sendRaw("GET /api/health HTTP/1.1\r\nAuthori zation: Bearer zzraw5\r\n" + end);
        HttpResponse<String> last = new Browser(port).get("/api/users/log_last");
        completed(last);

        assertThat(written()).doesNotContain("zzraw");
    }

    @Test
    void 読めないパラメーターは400にして値をログに書かない() throws Exception {
        Browser b = signup("log_param");
        String res = sendRaw("GET /api/users?handlePrefix=zzparam%zz HTTP/1.1\r\nAuthorization: Bearer " + b.accessToken()
                + "\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n");
        assertThat(res).startsWith("HTTP/1.1 400");
        completed(b.get("/api/users/log_param"));

        assertThat(written()).contains("\"status\":400").doesNotContain("zzparam");
    }

    @Test
    void フォーム形式のPUTの壊れた値で500にせずログにも書かない() throws Exception {
        String body = "displayName=zzform%zzform";
        String res = sendRaw("PUT /api/users/me HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n"
                + "Authorization: Bearer " + signup("log_form").accessToken()
                + "\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: " + body.length() + "\r\n\r\n" + body);
        assertThat(res).startsWith("HTTP/1.1 415");
        completed(new Browser(port).get("/api/users/log_last"));

        assertThat(written()).doesNotContain("zzform", "\"level\":\"ERROR\"");
    }

    long userId(String handle) {
        return jdbc.queryForObject("SELECT id FROM users WHERE handle = ?", Long.class, handle);
    }

    /** 応答を受け取らずに切断したリクエストの完了の行。応答の番号が分からないため、markStartの後のその人の行で選ぶ。 */
    JsonNode completedBy(long userId) throws Exception {
        for (int i = 0; i < 100; i++) {
            List<JsonNode> lines = written().lines().filter(l -> l.contains("request_completed")).map(json::readTree)
                    .filter(l -> l.path("user_id").asString("").equals(Long.toString(userId))).toList();
            if (!lines.isEmpty()) {
                assertThat(lines).hasSize(1);
                // 完了の行の後に、/errorへの回し直しの中でERRORが出ることがある。それも見逃さないよう待つ
                Thread.sleep(300);
                return lines.getFirst();
            }
            Thread.sleep(50);
        }
        throw new AssertionError("完了の行が出ていません");
    }

    /** 本文の長さを実際より長く（JSONの上限の16KBより短く）伝え、途中まで送って切る。resetがtrueなら、終わりを知らせずに接続を壊す（RST）。 */
    void sendHalfAndCut(String requestLine, String contentType, Browser b, String body, boolean reset) throws Exception {
        try (Socket socket = new Socket("127.0.0.1", port)) {
            socket.getOutputStream().write((requestLine + " HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer " + b.accessToken()
                    + "\r\nContent-Type: " + contentType + "\r\nContent-Length: 10000\r\n\r\n" + body)
                    .getBytes(StandardCharsets.UTF_8));
            socket.getOutputStream().flush();
            // サーバーが本文を読み始めてから切る
            Thread.sleep(300);
            if (reset) {
                socket.setSoLinger(true, 0);
            }
        }
    }

    @Test
    void 画像を返す途中で利用者が切断してもERRORにしない() throws Exception {
        Browser b = signup("log_cut_get");
        HttpResponse<String> posted = b.postMultipart("/api/posts", List.of(Browser.Part.text("body", "画像"),
                new Browser.Part("images", "a.png", "image/png", TestImages.png(4, 4))));
        assertThat(posted.statusCode()).isEqualTo(201);
        completed(posted);
        long userId = userId("log_cut_get");
        Map<String, Object> image = jdbc.queryForMap("SELECT i.id, i.storage_key FROM post_images i"
                + " JOIN posts p ON p.id = i.post_id WHERE p.user_id = ?", userId);
        // 通信の緩衝に収まると、切断の前に送り終わってしまう
        Path stored = imageDir.resolve((String) image.get("storage_key"));
        Files.write(stored, new byte[30 * 1024 * 1024]);
        markStart();

        try (Socket socket = new Socket("127.0.0.1", port)) {
            socket.getOutputStream().write(("GET /api/images/" + image.get("id") + " HTTP/1.1\r\nHost: 127.0.0.1\r\n"
                    + "Authorization: Bearer " + b.accessToken() + "\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1));
            socket.getOutputStream().flush();
            assertThat(new String(socket.getInputStream().readNBytes(12), StandardCharsets.ISO_8859_1)).isEqualTo("HTTP/1.1 200");
        }

        JsonNode line = completedBy(userId);
        // 実行のたびに大きなファイルがたまらないよう、空にする
        Files.write(stored, new byte[0]);
        assertThat(line.get("status").asInt()).isEqualTo(200);
        assertThat(line.get("path").asString()).isEqualTo("/api/images/{id}");
        assertThat(written()).doesNotContain("\"level\":\"ERROR\"", "\"level\":\"WARN\"");
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void 画像を受け取る途中で利用者が切断してもERRORにせず投稿も残さない(boolean reset) throws Exception {
        String handle = reset ? "log_cut_up_rst" : "log_cut_up";
        Browser b = signup(handle);
        long files = storedFiles();

        sendHalfAndCut("POST /api/posts", "multipart/form-data; boundary=cut", b,
                "--cut\r\nContent-Disposition: form-data; name=\"images\"; filename=\"a.png\"\r\n"
                        + "Content-Type: image/png\r\n\r\n" + "x".repeat(100_000), reset);

        assertThat(completedBy(userId(handle)).get("status").asInt()).isEqualTo(400);
        assertThat(written()).doesNotContain("\"level\":\"ERROR\"", "\"level\":\"WARN\"");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM posts WHERE user_id = ?", Long.class, userId(handle))).isZero();
        assertThat(storedFiles()).isEqualTo(files);
    }

    long storedFiles() throws Exception {
        try (Stream<Path> list = Files.list(imageDir)) {
            return list.count();
        }
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void JSONを受け取る途中で利用者が切断してもERRORにしない(boolean reset) throws Exception {
        String handle = reset ? "log_cut_js_rst" : "log_cut_js";
        Browser b = signup(handle);

        sendHalfAndCut("PUT /api/users/me", "application/json", b, "{\"displayName\":\"x", reset);

        assertThat(completedBy(userId(handle)).get("status").asInt()).isEqualTo(400);
        assertThat(written()).doesNotContain("\"level\":\"ERROR\"", "\"level\":\"WARN\"");
    }

    static final String UNREADABLE = "リクエストの形が正しくありません";

    /** image/pngは、エラーの本文（JSON）を受け取れないと伝えるAccept。 */
    @ParameterizedTest
    @CsvSource({
            "/api/posts?before=zzlong, application/json",
            "/api/posts?before=zzlong, image/png",
            "/api/posts/zzpath, application/json",
            "/api/posts/zzpath, image/png",
            "/api/posts/99999999999999999999zz, image/png"})
    void 型の変換の失敗は400にして値をログに書かない(String path, String accept) throws Exception {
        String token = signup("log_t_" + Long.toString(System.nanoTime() % 1_000_000_000L, 36)).accessToken();
        markStart();

        assertRefusedQuietly(exchange("GET " + path, token, accept, null), 400, UNREADABLE);
    }

    /** 範囲を超えた数は、送った数字そのものが例外の文言に入る。 */
    @Test
    void 範囲を超えた番号をログに書かない() throws Exception {
        String token = signup("log_big").accessToken();
        markStart();

        assertRefusedQuietly(exchange("GET /api/posts?before=98765432109876543210", token, "image/png", null), 400, UNREADABLE);
        assertThat(written()).doesNotContain("98765432109876543210");
    }

    @ParameterizedTest
    @ValueSource(strings = {"application/json", "image/png"})
    void JSONの読み取りの失敗は400にして値をログに書かない(String accept) throws Exception {
        for (String body : List.of("{\"email\":\"zzcut", "{\"email\":{\"zzkey\":\"zzvalue\"}}", "zzbare", "{\"email\":\"zz\\q\"}")) {
            markStart();
            assertRefusedQuietly(exchange("POST /api/auth/login", null, accept, body), 400, UNREADABLE);
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"application/json", "image/png"})
    void 入力検証の失敗は400にしてメールアドレスとパスワードをログに書かない(String accept) throws Exception {
        String body = "{\"email\":\"zzmail\",\"password\":\"zzpass\",\"handle\":\"ZZ\",\"displayName\":\"zzname\\n2\"}";

        assertRefusedQuietly(exchange("POST /api/auth/signup", null, accept, body), 400, "入力内容を確かめてください");
    }

    @Test
    void Acceptが合わなくてもエラーは決めた状態コードと共通の形で返す() throws Exception {
        assertRefusedQuietly(exchange("POST /api/auth/login", null, "image/png",
                "{\"email\":\"zz@example.com\",\"password\":\"zzpass\"}"), 401, "メールアドレスかパスワードが違います");
        String token = signup("log_accept").accessToken();
        markStart();
        assertRefusedQuietly(exchange("GET /api/users/log_accept", token, "image/png", null), 406, "対応していない形式です");
        // /errorへ回し直す経路
        assertThat(exchange("GET /api/posts/987654321", token, "image/png", null))
                .startsWith("HTTP/1.1 500").contains("{\"message\":\"サーバーでエラーが起きました\"");
    }

    /**
     * Acceptの使えない文字は、Spring Securityがフィルターの中で本文の無い400にする。
     * Accept-Languageは断られず、ふだんどおりに処理される。どちらの値もログに出ない。
     */
    @Test
    void 使えない文字の入ったヘッダーの値をログに書かない() throws Exception {
        String token = signup("log_header").accessToken();
        markStart();

        assertThat(exchange("GET /api/users/log_header", token, "zzaccept\u0085", null)).startsWith("HTTP/1.1 400");
        assertRefusedQuietly(exchange("POST /api/auth/login", null, "application/json\r\nAccept-Language: zzlang\u0085",
                "{\"email\":\"\",\"password\":\"p\"}"), 400, "入力内容を確かめてください");
    }

    @ParameterizedTest
    @ValueSource(strings = {"/api/posts//zzslash", "/api/posts;zzsemi=1", "/api/users/zz%00nul", "/api/posts/%2e%2e/zzdot"})
    void 断られるURLの値をログに書かない(String path) throws Exception {
        String token = signup("log_u_" + Long.toString(System.nanoTime() % 1_000_000_000L, 36)).accessToken();
        markStart();

        assertThat(exchange("GET " + path, token, "application/json", null)).startsWith("HTTP/1.1 400");
        completed(new Browser(port).get("/api/users/log_last"));
        assertThat(written()).doesNotContain("zz", "\"level\":\"ERROR\"", "\"level\":\"WARN\"");
    }

    @Test
    void 形の正しくないアクセストークンをログに書かない() throws Exception {
        assertRefusedQuietly(exchange("GET /api/posts", "zztoken.zztoken.zztoken", "application/json", null), 401, "ログインしてください");
        assertRefusedQuietly(exchange("GET /api/posts", "zz token", "application/json", null), 401, "ログインしてください");
    }

    /** PostgreSQLはNULを保存も検索もできないため、入力検証で断らないと500になり、監視の誤報になる。 */
    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "/api/auth/signup | {\"email\":\"zznul@example.com\",\"password\":\"zzpass_77\",\"handle\":\"zznul\",\"displayName\":\"zz\\u0000name\"}",
            "/api/auth/login  | {\"email\":\"zz\\u0000mail\",\"password\":\"zzpass_77\"}"})
    void NULを含む登録とログインは400にしてERRORも値もログに書かない(String path, String body) throws Exception {
        assertRefusedQuietly(exchange("POST " + path, null, "application/json", body), 400, "入力内容を確かめてください");
    }

    /** ログインはSpring Securityが、登録はMyBatisの例外が、それぞれDBの例外を包む。 */
    @ParameterizedTest
    @ValueSource(strings = {"signup", "login"})
    void DBの例外のERRORに渡した値を書かない(String action) throws Exception {
        String token = signup("log_db_" + action).accessToken();
        markStart();
        String res = exchange("GET /api/test/db-failure/" + action, token, "application/json", null);

        assertThat(res).startsWith("HTTP/1.1 500").contains("{\"message\":\"サーバーでエラーが起きました\"");
        String id = res.lines().filter(l -> l.startsWith("X-Request-Id: ")).findFirst().orElseThrow().substring(14);
        List<JsonNode> lines = linesWith(id);
        assertThat(lines).extracting(l -> l.get("level").asString()).containsExactly("ERROR", "INFO");
        assertThat(lines.getFirst().get("stack_trace").asString()).contains("PSQLException");
        assertThat(written()).doesNotContain("zz");
    }

    @Test
    void 読み込めない画像の中の文字をログに書かない() throws Exception {
        Browser b = signup("log_png");
        markStart();
        HttpResponse<String> res = b.postMultipart("/api/posts", List.of(Browser.Part.text("body", "zzbody"),
                new Browser.Part("images", "zzfile.png", "image/png", TestImages.brokenPngWithText("zzchunk"))));

        assertThat(res.statusCode()).isEqualTo(400);
        assertThat(linesOf(res).getFirst().get("message").asString()).startsWith("画像を読み込めませんでした");
        assertThat(written()).doesNotContain("zz");
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void JSONを返す途中で利用者が切断してもERRORにしない(boolean reset) throws Exception {
        String handle = reset ? "log_cut_res_rst" : "log_cut_res";
        Browser b = signup(handle);
        markStart();

        try (Socket socket = requestJson(b, 30, 0)) {
            assertThat(new String(socket.getInputStream().readNBytes(12), StandardCharsets.ISO_8859_1)).isEqualTo("HTTP/1.1 200");
            socket.setSoLinger(reset, 0);
        }

        JsonNode line = completedBy(userId(handle));
        assertThat(line.get("status").asInt()).isEqualTo(200);
        assertThat(line.get("path").asString()).isEqualTo("/api/test/json");
        assertThat(written()).doesNotContain("\"level\":\"ERROR\"", "\"level\":\"WARN\"");
    }

    /** 処理の間に切れ、書き始めたときには相手がいない場合。数バイトのJSONでは書き込みが失敗せず、切断の扱いを確かめられない。 */
    @Test
    void JSONを返し始める前に利用者が切断してもERRORにしない() throws Exception {
        Browser b = signup("log_cut_wait");
        markStart();

        try (Socket socket = requestJson(b, 1, 1000)) {
            Thread.sleep(300);
            socket.setSoLinger(true, 0);
        }

        // 書き始めるまで切断に気付かないため、送ろうとした値になる
        assertThat(completedBy(userId("log_cut_wait")).get("status").asInt()).isEqualTo(200);
        assertThat(written()).doesNotContain("\"level\":\"ERROR\"", "\"level\":\"WARN\"");
    }

    Socket requestJson(Browser b, int megabytes, long waitMillis) throws Exception {
        Socket socket = new Socket("127.0.0.1", port);
        socket.getOutputStream().write(("GET /api/test/json?megabytes=" + megabytes + "&waitMillis=" + waitMillis
                + " HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer " + b.accessToken() + "\r\n\r\n")
                .getBytes(StandardCharsets.ISO_8859_1));
        socket.getOutputStream().flush();
        return socket;
    }

    @Test
    void DBの制約違反の例外に行の値が入らない() {
        Throwable thrown = catchThrowable(() -> jdbc.update(
                "INSERT INTO users (email, password_hash, handle, display_name) VALUES (?, 'h', NULL, 'x')", "zzrow@example.com"));

        assertThat(thrown).isInstanceOf(DataIntegrityViolationException.class);
        StringWriter trace = new StringWriter();
        thrown.printStackTrace(new PrintWriter(trace));
        assertThat(trace.toString()).contains("\"handle\"").doesNotContain("zzrow");
    }
}
