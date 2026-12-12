package jp.raisetech.raisetimeline.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;
import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 登録・ログイン・ログアウト・自分の情報のAPIを、実際のサーバーに送って確かめる。
 * 書き込みはコミットされるが、DBはTestcontainersの使い捨てで、終わるとコンテナごと消える。
 * テスト同士がぶつからないよう、メールアドレスとユーザーIDは毎回別の値にする。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "server.address=127.0.0.1")
@Import(TestcontainersConfiguration.class)
class AuthApiTest {

    static final AtomicInteger SEQ = new AtomicInteger();
    static final String PASSWORD = "pass_word1";
    static final String UNAUTHORIZED = "{\"message\":\"ログインしてください\",\"errors\":[]}";
    static final String FORBIDDEN = "{\"message\":\"この操作はできません\",\"errors\":[]}";
    static final String LOGIN_FAILED = "{\"message\":\"メールアドレスかパスワードが違います\",\"errors\":[]}";

    @LocalServerPort
    int port;

    @Autowired
    JdbcTemplate jdbc;

    Browser browser() {
        return new Browser(port);
    }

    /** 毎回別のユーザーID（u + 番号）。 */
    static String newHandle() {
        return "u" + SEQ.incrementAndGet() + "_" + (System.nanoTime() % 100000);
    }

    static String signupJson(String email, String password, String handle, String displayName) {
        return "{\"email\":" + q(email) + ",\"password\":" + q(password) + ",\"handle\":" + q(handle)
                + ",\"displayName\":" + q(displayName) + "}";
    }

    static String loginJson(String email, String password) {
        return "{\"email\":" + q(email) + ",\"password\":" + q(password) + "}";
    }

    /** JSONの文字列。テストの値は改行と引用符だけを書き換えれば足りる。 */
    static String q(String s) {
        return s == null ? "null" : "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n") + "\"";
    }

    /** 登録してログインした状態のブラウザを返す。 */
    record Account(Browser browser, String email, String handle) {}

    Account signedUp() throws Exception {
        String handle = newHandle();
        String email = handle + "@example.com";
        Browser b = browser();
        HttpResponse<String> res = b.postWithCsrf("/api/auth/signup", signupJson(email, PASSWORD, handle, "テスト"));
        assertThat(res.statusCode()).isEqualTo(201);
        return new Account(b, email, handle);
    }

    HttpResponse<String> signup(String email, String password, String handle, String displayName) throws Exception {
        return browser().postWithCsrf("/api/auth/signup", signupJson(email, password, handle, displayName));
    }

    long countUsers(String handle) {
        return jdbc.queryForObject("SELECT count(*) FROM users WHERE handle = ?", Long.class, handle);
    }

    // T-1
    @Test
    void csrfはトークンをJavaScriptから読めるCookieで返す() throws Exception {
        HttpResponse<String> res = browser().get("/api/auth/csrf");
        assertThat(res.statusCode()).isEqualTo(204);
        String cookie = Browser.setCookie(res, "XSRF-TOKEN");
        assertThat(cookie).isNotNull().contains("Path=/").contains("SameSite=Lax").doesNotContainIgnoringCase("HttpOnly");
        assertThat(cookie.split(";")[0]).isNotEqualTo("XSRF-TOKEN=");
    }

    // T-2
    @Test
    void 登録するとログインした状態になり自分の情報を返す() throws Exception {
        String handle = newHandle();
        String email = handle + "@example.com";
        Browser b = browser();
        HttpResponse<String> res = b.postWithCsrf("/api/auth/signup", signupJson(email, PASSWORD, handle, "  太郎  "));

        assertThat(res.statusCode()).isEqualTo(201);
        long id = jdbc.queryForObject("SELECT id FROM users WHERE handle = ?", Long.class, handle);
        String expected = "{\"id\":" + id + ",\"email\":\"" + email + "\",\"handle\":\"" + handle + "\",\"displayName\":\"太郎\"}";
        assertThat(res.body()).isEqualTo(expected);
        assertThat(jdbc.queryForObject("SELECT display_name FROM users WHERE id = ?", String.class, id)).isEqualTo("太郎");

        // パスワードはBCryptのハッシュ（接頭辞なし）で保存し、応答には出さない
        String hash = jdbc.queryForObject("SELECT password_hash FROM users WHERE id = ?", String.class, id);
        assertThat(hash).startsWith("$2a$").doesNotContain(PASSWORD);
        assertThat(res.body()).doesNotContain(PASSWORD).doesNotContain(hash).doesNotContain("password");

        HttpResponse<String> me = b.get("/api/auth/me");
        assertThat(me.statusCode()).isEqualTo(200);
        assertThat(me.body()).isEqualTo(expected);
    }

    // T-3、T-5の一部（CSRF）
    @Test
    void CSRFトークンが無いか違うと登録ログインログアウトは403になり登録されない() throws Exception {
        String handle = newHandle();
        String json = signupJson(handle + "@example.com", PASSWORD, handle, "テスト");
        HttpResponse<String> none = browser().postWithoutToken("/api/auth/signup", json);
        assertThat(none.statusCode()).isEqualTo(403);
        assertThat(none.body()).isEqualTo(FORBIDDEN);

        Browser withCookie = browser();
        withCookie.get("/api/auth/csrf");
        assertThat(withCookie.postWithToken("/api/auth/signup", json, "wrong").statusCode()).isEqualTo(403);
        assertThat(countUsers(handle)).isZero();

        Account a = signedUp();
        String login = loginJson(a.email(), PASSWORD);
        assertThat(browser().postWithoutToken("/api/auth/login", login).statusCode()).isEqualTo(403);
        assertThat(a.browser().postWithToken("/api/auth/login", login, "wrong").statusCode()).isEqualTo(403);
        assertThat(a.browser().postWithoutToken("/api/auth/logout", "{}").statusCode()).isEqualTo(403);
        assertThat(a.browser().postWithToken("/api/auth/logout", "{}", "wrong").statusCode()).isEqualTo(403);
        // ログアウトは拒否されたので、ログインは続いている
        assertThat(a.browser().get("/api/auth/me").statusCode()).isEqualTo(200);
    }

    // T-4
    @Test
    void 登録済みのメールアドレスとユーザーIDは409で項目を返す() throws Exception {
        Account a = signedUp();
        String upperEmail = a.email().toUpperCase();

        HttpResponse<String> email = signup(upperEmail, PASSWORD, newHandle(), "テスト");
        assertThat(email.statusCode()).isEqualTo(409);
        assertThat(email.body()).isEqualTo(
                "{\"message\":\"登録済みの項目があります\",\"errors\":[{\"field\":\"email\",\"message\":\"このメールアドレスは使えません\"}]}");

        HttpResponse<String> handle = signup(newHandle() + "@example.com", PASSWORD, a.handle(), "テスト");
        assertThat(handle.statusCode()).isEqualTo(409);
        assertThat(handle.body()).isEqualTo(
                "{\"message\":\"登録済みの項目があります\",\"errors\":[{\"field\":\"handle\",\"message\":\"このユーザーIDは使えません\"}]}");

        HttpResponse<String> both = signup(a.email(), PASSWORD, a.handle(), "テスト");
        assertThat(both.statusCode()).isEqualTo(409);
        assertThat(both.body()).contains("\"field\":\"email\"").contains("\"field\":\"handle\"");
    }

    /** 254文字のメールアドレス（ローカル部64文字、ドメインのラベル63文字まで）。 */
    static String email254(String prefix) {
        String local = (prefix + "a".repeat(64)).substring(0, 64);
        return local + "@" + "b".repeat(63) + "." + "c".repeat(63) + "." + "d".repeat(57) + ".com";
    }

    // T-5（上限・下限ちょうどは登録できる）
    @Test
    void 入力のルールの上限下限ちょうどの値は登録できる() throws Exception {
        String e254 = email254(newHandle());
        assertThat(e254).hasSize(254);
        assertThat(signup(e254, "a".repeat(72), newHandle(), "あ".repeat(30)).statusCode()).isEqualTo(201);
        assertThat(signup(newHandle() + "@example.com", "!~aZ09#$", newHandle(), "x").statusCode()).isEqualTo(201);

        // 3文字のユーザーIDはこのテストだけが使う
        assertThat(signup(newHandle() + "@example.com", PASSWORD, "x3_", "x").statusCode()).isEqualTo(201);
        String h15 = (newHandle() + "_".repeat(15)).substring(0, 15);
        assertThat(signup(newHandle() + "@example.com", PASSWORD, h15, "x").statusCode()).isEqualTo(201);

        // 絵文字（サロゲートペア）もコードポイントで1文字と数える
        assertThat(signup(newHandle() + "@example.com", PASSWORD, newHandle(), "😀".repeat(30)).statusCode()).isEqualTo(201);
    }

    void assertRejected(HttpResponse<String> res, String field) {
        assertThat(res.statusCode()).isEqualTo(400);
        assertThat(res.body()).startsWith("{\"message\":\"入力内容を確かめてください\"").contains("\"field\":\"" + field + "\"");
    }

    // T-5（外れた値は400）
    @Test
    void 入力のルールから外れた値は400で項目を返し登録しない() throws Exception {
        String e255 = email254(newHandle()).replace(".com", "d.com");
        assertThat(e255).hasSize(255);
        String ok = newHandle() + "@example.com";

        assertRejected(signup(e255, PASSWORD, newHandle(), "x"), "email");
        assertRejected(signup("not-an-email", PASSWORD, newHandle(), "x"), "email");
        assertRejected(signup("あ" + ok, PASSWORD, newHandle(), "x"), "email");
        assertRejected(signup("", PASSWORD, newHandle(), "x"), "email");
        assertRejected(signup(ok, "a".repeat(7), newHandle(), "x"), "password");
        assertRejected(signup(ok, "a".repeat(73), newHandle(), "x"), "password");
        assertRejected(signup(ok, "pass word1", newHandle(), "x"), "password");
        assertRejected(signup(ok, "パスワード1234", newHandle(), "x"), "password");
        assertRejected(signup(ok, PASSWORD, "ab", "x"), "handle");
        assertRejected(signup(ok, PASSWORD, "a".repeat(16), "x"), "handle");
        assertRejected(signup(ok, PASSWORD, "Taro_1", "x"), "handle");
        assertRejected(signup(ok, PASSWORD, "taro-1", "x"), "handle");
        assertRejected(signup(ok, PASSWORD, newHandle(), "あ".repeat(31)), "displayName");
        assertRejected(signup(ok, PASSWORD, newHandle(), "😀".repeat(31)), "displayName");
        assertRejected(signup(ok, PASSWORD, newHandle(), " 　\n "), "displayName");
        assertRejected(signup(ok, PASSWORD, newHandle(), "一行目\n二行目"), "displayName");

        HttpResponse<String> missing = browser().postWithCsrf("/api/auth/signup", "{}");
        assertThat(missing.statusCode()).isEqualTo(400);
        assertThat(missing.body()).contains("\"field\":\"email\"").contains("\"field\":\"password\"")
                .contains("\"field\":\"handle\"").contains("\"field\":\"displayName\"");

        assertThat(jdbc.queryForObject("SELECT count(*) FROM users WHERE email = ?", Long.class, ok)).isZero();
    }

    /** 同じ内容の登録を2つ同時に送り、状態コードを返す。 */
    List<Integer> signupConcurrently(String json1, String json2) throws Exception {
        Browser b1 = browser();
        Browser b2 = browser();
        b1.get("/api/auth/csrf");
        b2.get("/api/auth/csrf");
        CountDownLatch start = new CountDownLatch(1);
        CompletableFuture<Integer> f1 = CompletableFuture.supplyAsync(() -> sendAfter(start, b1, json1));
        CompletableFuture<Integer> f2 = CompletableFuture.supplyAsync(() -> sendAfter(start, b2, json2));
        start.countDown();
        return List.of(f1.get(), f2.get());
    }

    static int sendAfter(CountDownLatch start, Browser b, String json) {
        try {
            start.await();
            return b.post("/api/auth/signup", json).statusCode();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    // T-6
    @Test
    void 同じメールアドレスかユーザーIDの登録が同時に届いても成功は1件だけ() throws Exception {
        for (int i = 0; i < 5; i++) {
            String email = newHandle() + "@example.com";
            List<Integer> byEmail = signupConcurrently(
                    signupJson(email, PASSWORD, newHandle(), "x"), signupJson(email, PASSWORD, newHandle(), "x"));
            assertThat(byEmail).containsExactlyInAnyOrder(201, 409);

            String handle = newHandle();
            List<Integer> byHandle = signupConcurrently(
                    signupJson(newHandle() + "@example.com", PASSWORD, handle, "x"),
                    signupJson(newHandle() + "@example.com", PASSWORD, handle, "x"));
            assertThat(byHandle).containsExactlyInAnyOrder(201, 409);
            assertThat(countUsers(handle)).isEqualTo(1);
        }
    }

    // T-7
    @Test
    void ログインするとセッションIDとCSRFトークンが作り直される() throws Exception {
        Account a = signedUp();
        Browser b = browser();
        b.get("/api/auth/csrf");
        String tokenBefore = b.cookies.get("XSRF-TOKEN");
        // ログイン前にセッションを作っておく（ログインに失敗するとセッションは作られない）
        Browser anonymous = b.copy();

        HttpResponse<String> res = b.post("/api/auth/login", loginJson(a.email().toUpperCase(), PASSWORD));
        assertThat(res.statusCode()).isEqualTo(200);
        assertThat(res.body()).contains("\"handle\":\"" + a.handle() + "\"").doesNotContain("password");
        assertThat(b.cookies.get("SESSION")).isNotNull();
        assertThat(b.cookies.get("XSRF-TOKEN")).isNotNull().isNotEqualTo(tokenBefore);
        assertThat(b.get("/api/auth/me").statusCode()).isEqualTo(200);
        assertThat(anonymous.get("/api/auth/me").statusCode()).isEqualTo(401);

        // ログイン済みのブラウザでもう一度ログインすると、セッションIDが変わり、前のIDは使えない
        Browser before = b.copy();
        assertThat(b.post("/api/auth/login", loginJson(a.email(), PASSWORD)).statusCode()).isEqualTo(200);
        assertThat(b.cookies.get("SESSION")).isNotEqualTo(before.cookies.get("SESSION"));
        assertThat(before.get("/api/auth/me").statusCode()).isEqualTo(401);
        assertThat(b.get("/api/auth/me").statusCode()).isEqualTo(200);
    }

    // T-8
    @Test
    void メールアドレスが違う場合とパスワードが違う場合は同じ401を返す() throws Exception {
        Account a = signedUp();
        HttpResponse<String> wrongEmail = browser().postWithCsrf("/api/auth/login", loginJson("no-" + a.email(), PASSWORD));
        HttpResponse<String> wrongPassword = browser().postWithCsrf("/api/auth/login", loginJson(a.email(), PASSWORD + "x"));
        assertThat(wrongEmail.statusCode()).isEqualTo(401);
        assertThat(wrongPassword.statusCode()).isEqualTo(401);
        assertThat(wrongEmail.body()).isEqualTo(LOGIN_FAILED);
        assertThat(wrongPassword.body()).isEqualTo(LOGIN_FAILED);
    }

    @Test
    void 長すぎるパスワードや全角のパスワードでのログインは401で空と欠けは400() throws Exception {
        Account a = signedUp();
        for (String password : List.of("a".repeat(73), "あ".repeat(25), "a".repeat(1000))) {
            HttpResponse<String> res = browser().postWithCsrf("/api/auth/login", loginJson(a.email(), password));
            assertThat(res.statusCode()).isEqualTo(401);
            assertThat(res.body()).isEqualTo(LOGIN_FAILED);
        }
        assertRejected(browser().postWithCsrf("/api/auth/login", loginJson(a.email(), "")), "password");
        assertRejected(browser().postWithCsrf("/api/auth/login", loginJson("", PASSWORD)), "email");
        assertRejected(browser().postWithCsrf("/api/auth/login", "{}"), "email");
        assertRejected(browser().postWithCsrf("/api/auth/login", loginJson(email254("x").replace(".com", "d.com"), PASSWORD)), "email");
    }

    // T-9
    @Test
    void ログアウトすると以前のCookieでは自分の情報を取得できずセッションの行が消える() throws Exception {
        Account a = signedUp();
        Browser old = a.browser().copy();
        long sessionsBefore = sessionsOf(a.handle());
        assertThat(sessionsBefore).isEqualTo(1);

        HttpResponse<String> res = a.browser().post("/api/auth/logout", "{}");
        assertThat(res.statusCode()).isEqualTo(204);
        assertThat(old.get("/api/auth/me").statusCode()).isEqualTo(401);
        assertThat(a.browser().get("/api/auth/me").statusCode()).isEqualTo(401);
        assertThat(sessionsOf(a.handle())).isZero();
    }

    @Test
    void ログインしていないときのログアウトは401() throws Exception {
        HttpResponse<String> res = browser().postWithCsrf("/api/auth/logout", "{}");
        assertThat(res.statusCode()).isEqualTo(401);
        assertThat(res.body()).isEqualTo(UNAUTHORIZED);
    }

    @Test
    void 複数の端末でログインでき片方のログアウトはほかの端末に影響しない() throws Exception {
        Account a = signedUp();
        Browser other = browser();
        assertThat(other.postWithCsrf("/api/auth/login", loginJson(a.email(), PASSWORD)).statusCode()).isEqualTo(200);
        assertThat(sessionsOf(a.handle())).isEqualTo(2);

        assertThat(a.browser().post("/api/auth/logout", "{}").statusCode()).isEqualTo(204);
        assertThat(a.browser().get("/api/auth/me").statusCode()).isEqualTo(401);
        assertThat(other.get("/api/auth/me").statusCode()).isEqualTo(200);
    }

    long sessionsOf(String handle) {
        return jdbc.queryForObject("SELECT count(*) FROM spring_session WHERE principal_name = ?", Long.class, handle);
    }

    // T-10
    @Test
    void ログインしていないとログインが要るAPIは401を共通の形で返す() throws Exception {
        for (String path : List.of("/api/auth/me", "/api/posts", "/api/no-such-path")) {
            HttpResponse<String> res = browser().get(path);
            assertThat(res.statusCode()).as(path).isEqualTo(401);
            assertThat(res.body()).as(path).isEqualTo(UNAUTHORIZED);
        }
        assertThat(browser().get("/api/health").statusCode()).isEqualTo(200);
    }

    // T-11
    @Test
    void ログインの状態はDBに7日の期限で保存されCookieはHttpOnlyとSameSiteLaxでハッシュは保存されない() throws Exception {
        String handle = newHandle();
        Browser b = browser();
        HttpResponse<String> res = b.postWithCsrf("/api/auth/signup", signupJson(handle + "@example.com", PASSWORD, handle, "x"));
        String cookie = Browser.setCookie(res, "SESSION");
        assertThat(cookie).isNotNull().contains("HttpOnly").contains("SameSite=Lax").contains("Path=/");

        assertThat(jdbc.queryForObject("SELECT max_inactive_interval FROM spring_session WHERE principal_name = ?",
                Integer.class, handle)).isEqualTo(7 * 24 * 60 * 60);

        String hash = jdbc.queryForObject("SELECT password_hash FROM users WHERE handle = ?", String.class, handle);
        List<byte[]> attributes = jdbc.queryForList(
                "SELECT a.attribute_bytes FROM spring_session_attributes a JOIN spring_session s ON s.primary_id = a.session_primary_id"
                        + " WHERE s.principal_name = ?", byte[].class, handle);
        assertThat(attributes).isNotEmpty();
        for (byte[] bytes : attributes) {
            String text = new String(bytes, java.nio.charset.StandardCharsets.ISO_8859_1);
            assertThat(text).doesNotContain(hash).doesNotContain(PASSWORD);
        }

        // 同じユーザーでログインした場合も、照合に使ったハッシュは残さない
        Browser other = browser();
        assertThat(other.postWithCsrf("/api/auth/login", loginJson(handle + "@example.com", PASSWORD)).statusCode()).isEqualTo(200);
        for (byte[] bytes : jdbc.queryForList(
                "SELECT a.attribute_bytes FROM spring_session_attributes a JOIN spring_session s ON s.primary_id = a.session_primary_id"
                        + " WHERE s.principal_name = ?", byte[].class, handle)) {
            assertThat(new String(bytes, java.nio.charset.StandardCharsets.ISO_8859_1)).doesNotContain(hash);
        }
    }

    @Test
    void 期限が切れたセッションでは401になる() throws Exception {
        Account a = signedUp();
        // Spring Sessionは最後の操作の日時と期限の長さから期限切れを決める。最後の操作を8日前にする
        long eightDaysAgo = System.currentTimeMillis() - 8L * 24 * 60 * 60 * 1000;
        jdbc.update("UPDATE spring_session SET last_access_time = ?, expiry_time = ? WHERE principal_name = ?",
                eightDaysAgo, eightDaysAgo + 7L * 24 * 60 * 60 * 1000, a.handle());
        HttpResponse<String> res = a.browser().get("/api/auth/me");
        assertThat(res.statusCode()).isEqualTo(401);
        assertThat(res.body()).isEqualTo(UNAUTHORIZED);
    }
}
