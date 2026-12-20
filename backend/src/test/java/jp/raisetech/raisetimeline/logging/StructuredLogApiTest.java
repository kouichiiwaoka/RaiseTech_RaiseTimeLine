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
import java.util.List;
import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import jp.raisetech.raisetimeline.auth.Browser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * ログのファイルに出るJSONを、実際のサーバーに送って確かめる（docs/monitoring-design.md「ログの設計」）。
 * ファイルはほかのテストと共用のため、応答のX-Request-Idか、テストを始めた位置で行を選ぶ。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "server.address=127.0.0.1")
@Import({TestcontainersConfiguration.class, StructuredLogApiTest.BrokenFilterConfig.class})
class StructuredLogApiTest {

    static final String PASSWORD = "Secret_pass_77";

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

    @LocalServerPort
    int port;

    @Value("${logging.file.name}")
    Path file;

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
        return new String(all, (int) start, (int) (all.length - start), StandardCharsets.UTF_8);
    }

    /** 応答の番号の付いた行。完了の行は応答の後に書かれることがあるため、出るまで待つ。 */
    List<JsonNode> linesOf(HttpResponse<String> res) throws Exception {
        String id = res.headers().firstValue("X-Request-Id").orElseThrow();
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
        return b.post("/api/auth/signup", "{\"email\":\"" + handle + "@example.com\",\"password\":\"" + PASSWORD
                + "\",\"handle\":\"" + handle + "\",\"displayName\":\"x\"}");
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
        try (Socket socket = new Socket("127.0.0.1", port)) {
            socket.setSoTimeout(5000);
            socket.getOutputStream().write(text.getBytes(StandardCharsets.ISO_8859_1));
            socket.getOutputStream().flush();
            return new String(socket.getInputStream().readAllBytes(), StandardCharsets.ISO_8859_1).lines().findFirst().orElse("");
        }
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
