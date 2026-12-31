package jp.raisetech.raisetimeline.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.nimbusds.jose.jwk.source.ImmutableSecret;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.IntStream;
import javax.crypto.spec.SecretKeySpec;
import javax.sql.DataSource;
import jp.raisetech.raisetimeline.HeldTransaction;
import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;

/**
 * 登録・ログイン・トークンの作り直し・ログアウト・自分の情報のAPIを、実際のサーバーに送って確かめる。
 * 書き込みはコミットされるが、DBはTestcontainersの使い捨てで、終わるとコンテナごと消える。
 * テスト同士がぶつからないよう、メールアドレスとユーザーIDは毎回別の値にする。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"server.address=127.0.0.1", "app.jwt.secret=" + AuthApiTest.SECRET_BASE64})
@Import({TestcontainersConfiguration.class, TestClock.Config.class})
class AuthApiTest {

    /** テスト用の鍵（"test-secret-key-for-jwt-32bytes!"）。テストでトークンを偽造するために固定する。 */
    static final String SECRET_BASE64 = "dGVzdC1zZWNyZXQta2V5LWZvci1qd3QtMzJieXRlcyE=";
    static final AtomicInteger SEQ = new AtomicInteger();
    static final String PASSWORD = "pass_word1";
    static final String UNAUTHORIZED = "{\"message\":\"ログインしてください\",\"errors\":[]}";
    static final String LOGIN_FAILED = "{\"message\":\"メールアドレスかパスワードが違います\",\"errors\":[]}";

    @LocalServerPort
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    DataSource dataSource;

    @Autowired
    TestClock clock;

    @AfterEach
    void resetClock() {
        clock.reset();
    }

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
    record Account(Browser browser, String email, String handle, long id) {}

    Account signedUp() throws Exception {
        String handle = newHandle();
        String email = handle + "@example.com";
        Browser b = browser();
        HttpResponse<String> res = b.post("/api/auth/signup", signupJson(email, PASSWORD, handle, "テスト"));
        assertThat(res.statusCode()).isEqualTo(201);
        long id = jdbc.queryForObject("SELECT id FROM users WHERE handle = ?", Long.class, handle);
        return new Account(b, email, handle, id);
    }

    Browser loggedIn(Account a) throws Exception {
        Browser b = browser();
        assertThat(b.post("/api/auth/login", loginJson(a.email(), PASSWORD)).statusCode()).isEqualTo(200);
        return b;
    }

    HttpResponse<String> signup(String email, String password, String handle, String displayName) throws Exception {
        return browser().post("/api/auth/signup", signupJson(email, password, handle, displayName));
    }

    long countUsers(String handle) {
        return jdbc.queryForObject("SELECT count(*) FROM users WHERE handle = ?", Long.class, handle);
    }

    static void assertRefreshCookie(HttpResponse<String> res) {
        String cookie = Browser.setCookie(res, AuthController.REFRESH_COOKIE);
        assertThat(cookie).isNotNull().contains("Path=/api/auth/refresh").contains("HttpOnly").contains("SameSite=Strict")
                .contains("Max-Age=604800").doesNotContain("Secure");
    }

    static void assertClearedCookie(HttpResponse<String> res) {
        String cookie = Browser.setCookie(res, AuthController.REFRESH_COOKIE);
        assertThat(cookie).isNotNull().startsWith(AuthController.REFRESH_COOKIE + "=;").contains("Max-Age=0")
                .contains("Path=/api/auth/refresh").contains("HttpOnly").contains("SameSite=Strict");
    }

    // T1
    @Test
    void 登録するとアクセストークンと自分の情報を返しリフレッシュトークンのCookieが付く() throws Exception {
        String handle = newHandle();
        String email = handle + "@example.com";
        Browser b = browser();
        HttpResponse<String> res = b.post("/api/auth/signup", signupJson(email, PASSWORD, handle, "  太郎  "));

        assertThat(res.statusCode()).isEqualTo(201);
        long id = jdbc.queryForObject("SELECT id FROM users WHERE handle = ?", Long.class, handle);
        String user = "{\"id\":" + id + ",\"email\":\"" + email + "\",\"handle\":\"" + handle + "\",\"displayName\":\"太郎\"}";
        assertThat(res.body()).isEqualTo("{\"accessToken\":\"" + b.accessToken
                + "\",\"tokenType\":\"Bearer\",\"expiresIn\":300,\"user\":" + user + "}");
        assertRefreshCookie(res);
        assertThat(res.headers().firstValue("Cache-Control").orElse("")).contains("no-store");
        // セッションとCSRFのCookieは出さない
        assertThat(Browser.setCookie(res, "SESSION")).isNull();
        assertThat(Browser.setCookie(res, "XSRF-TOKEN")).isNull();

        // パスワードはBCryptのハッシュ（接頭辞なし）で保存し、応答には出さない
        String hash = jdbc.queryForObject("SELECT password_hash FROM users WHERE id = ?", String.class, id);
        assertThat(hash).startsWith("$2a$").doesNotContain(PASSWORD);
        assertThat(res.body()).doesNotContain(PASSWORD).doesNotContain(hash).doesNotContain("password");

        // リフレッシュトークンはSHA-256のハッシュだけを保存し、期限は7日
        List<String> hashes = jdbc.queryForList("SELECT token_hash FROM refresh_tokens WHERE user_id = ?", String.class, id);
        assertThat(hashes).containsExactly(RefreshTokenService.hash(b.refreshToken));
        assertThat(hashes.get(0)).isNotEqualTo(b.refreshToken).doesNotContain(b.refreshToken);
        Instant expires = jdbc.queryForObject("SELECT expires_at FROM refresh_tokens WHERE user_id = ?", Instant.class, id);
        assertThat(Duration.between(clock.instant(), expires)).isEqualTo(Duration.ofDays(7));

        HttpResponse<String> me = b.get("/api/auth/me");
        assertThat(me.statusCode()).isEqualTo(200);
        assertThat(me.body()).isEqualTo(user);
    }

    // T1
    @Test
    void ログインするとアクセストークンを返しリフレッシュトークンのCookieが付く() throws Exception {
        Account a = signedUp();
        Browser b = browser();
        HttpResponse<String> res = b.post("/api/auth/login", loginJson(a.email().toUpperCase(), PASSWORD));
        assertThat(res.statusCode()).isEqualTo(200);
        assertThat(res.body()).contains("\"accessToken\":\"" + b.accessToken + "\"")
                .contains("\"user\":{\"id\":" + a.id() + ",").doesNotContain("password");
        assertRefreshCookie(res);
        assertThat(b.get("/api/auth/me").statusCode()).isEqualTo(200);
    }

    // T7
    @Test
    void CSRFトークンなしで登録ログインでき古いCSRFのAPIは無い() throws Exception {
        Account a = signedUp();
        assertThat(loggedIn(a).accessToken).isNotNull();
        HttpResponse<String> anonymous = browser().get("/api/auth/csrf");
        assertThat(anonymous.statusCode()).isEqualTo(401);
        assertThat(a.browser().get("/api/auth/csrf").statusCode()).isEqualTo(404);
    }

    /** ヘッダーとクレームを指定して、テストの鍵で署名したトークン。 */
    static String sign(MacAlgorithm alg, String secret, JwtClaimsSet claims) {
        byte[] key = alg == MacAlgorithm.HS512 ? (secret + secret).getBytes(StandardCharsets.UTF_8) : secret.getBytes(StandardCharsets.UTF_8);
        NimbusJwtEncoder encoder = new NimbusJwtEncoder(new ImmutableSecret<>(new SecretKeySpec(key, "Hmac" + alg.getName().replace("HS", "SHA"))));
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(alg).build(), claims)).getTokenValue();
    }

    static final String SECRET = "test-secret-key-for-jwt-32bytes!";

    JwtClaimsSet.Builder claims(long userId) {
        Instant now = clock.instant();
        return JwtClaimsSet.builder().subject(Long.toString(userId)).claim("sid", UUID.randomUUID().toString())
                .issuedAt(now).expiresAt(now.plus(Duration.ofMinutes(5)));
    }

    static String b64(String s) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(s.getBytes(StandardCharsets.UTF_8));
    }

    // T2
    @Test
    void アクセストークンが無いか正しくないと401を共通の形で返す() throws Exception {
        Account a = signedUp();
        String valid = a.browser().accessToken;
        assertThat(browser().getWithAuthorization("/api/auth/me", "Bearer " + sign(MacAlgorithm.HS256, SECRET, claims(a.id()).build()))
                .statusCode()).as("テストの鍵で作ったトークンは通る").isEqualTo(200);

        String[] parts = valid.split("\\.");
        String payload = new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8);
        String tampered = parts[0] + "." + b64(payload.replace("\"sub\":\"" + a.id() + "\"", "\"sub\":\"1\"")) + "." + parts[2];
        String none = b64("{\"alg\":\"none\"}") + "." + parts[1] + ".";
        List<String> headers = List.of(
                "Bearer " + tampered,
                "Bearer " + none,
                "Bearer " + sign(MacAlgorithm.HS256, "another-secret-key-for-jwt-32by!", claims(a.id()).build()),
                "Bearer " + sign(MacAlgorithm.HS512, SECRET, claims(a.id()).build()),
                "Bearer " + sign(MacAlgorithm.HS256, SECRET, claims(a.id()).subject("abc").build()),
                "Bearer " + sign(MacAlgorithm.HS256, SECRET, claims(a.id()).claims(c -> c.remove("sid")).build()),
                "Bearer " + sign(MacAlgorithm.HS256, SECRET, claims(a.id()).claims(c -> c.remove("exp")).build()),
                "Bearer " + a.browser().refreshToken,
                "Bearer not.a.jwt",
                "Basic " + valid,
                valid);
        for (String header : headers) {
            HttpResponse<String> res = browser().getWithAuthorization("/api/auth/me", header);
            assertThat(res.statusCode()).as(header).isEqualTo(401);
            assertThat(res.body()).as(header).isEqualTo(UNAUTHORIZED);
        }
        for (String path : List.of("/api/auth/me", "/api/posts", "/api/no-such-path")) {
            HttpResponse<String> res = browser().get(path);
            assertThat(res.statusCode()).as(path).isEqualTo(401);
            assertThat(res.body()).as(path).isEqualTo(UNAUTHORIZED);
        }
        assertThat(browser().get("/api/health").statusCode()).isEqualTo(200);
    }

    // T2
    @Test
    void アクセストークンは5分まで使えその後は401() throws Exception {
        Account a = signedUp();
        clock.advance(Duration.ofMinutes(4).plusSeconds(59));
        assertThat(a.browser().get("/api/auth/me").statusCode()).isEqualTo(200);
        clock.advance(Duration.ofSeconds(1));
        // 期限ちょうどまでは使える（JwtTimestampValidatorは期限を過ぎたものを拒む）
        assertThat(a.browser().get("/api/auth/me").statusCode()).isEqualTo(200);
        clock.advance(Duration.ofSeconds(1));
        HttpResponse<String> res = a.browser().get("/api/auth/me");
        assertThat(res.statusCode()).isEqualTo(401);
        assertThat(res.body()).isEqualTo(UNAUTHORIZED);

        // 期限切れでもrefreshで取り直せる
        assertThat(a.browser().refresh().statusCode()).isEqualTo(200);
        assertThat(a.browser().get("/api/auth/me").statusCode()).isEqualTo(200);
    }

    @Test
    void ユーザーが消えたらアクセストークンがあっても自分の情報は401() throws Exception {
        Account a = signedUp();
        jdbc.update("DELETE FROM users WHERE id = ?", a.id());
        assertThat(a.browser().get("/api/auth/me").statusCode()).isEqualTo(401);
        assertThat(a.browser().refresh().statusCode()).isEqualTo(401);
    }

    // T3
    @Test
    void refreshで新しいアクセストークンとリフレッシュトークンが返り続けて作り直せる() throws Exception {
        Account a = signedUp();
        Browser b = a.browser();
        String oldAccess = b.accessToken;
        String oldRefresh = b.refreshToken;
        clock.advance(Duration.ofSeconds(1));

        HttpResponse<String> res = b.refresh();
        assertThat(res.statusCode()).isEqualTo(200);
        assertThat(res.body()).contains("\"tokenType\":\"Bearer\"").contains("\"expiresIn\":300")
                .contains("\"user\":{\"id\":" + a.id() + ",");
        assertRefreshCookie(res);
        assertThat(res.headers().firstValue("Cache-Control").orElse("")).contains("no-store");
        assertThat(b.accessToken).isNotEqualTo(oldAccess);
        assertThat(b.refreshToken).isNotNull().isNotEqualTo(oldRefresh);
        assertThat(b.get("/api/auth/me").statusCode()).isEqualTo(200);

        // 期限は作り直した時点から7日
        clock.advance(Duration.ofDays(6));
        assertThat(b.refresh().statusCode()).isEqualTo(200);
        clock.advance(Duration.ofDays(6));
        assertThat(b.refresh().statusCode()).isEqualTo(200);
    }

    /** そのトークンの系列で、失効していない行の数。 */
    long activeIn(String token) {
        String family = jdbc.queryForObject("SELECT family_id::text FROM refresh_tokens WHERE token_hash = ?", String.class,
                RefreshTokenService.hash(token));
        return jdbc.queryForObject(
                "SELECT count(*) FROM refresh_tokens WHERE family_id = CAST(? AS uuid) AND revoked_at IS NULL", Long.class, family);
    }

    // T4
    @Test
    void 使用済みのリフレッシュトークンが再び来たら系列をまとめて失効させる() throws Exception {
        Account a = signedUp();
        Browser attacker = a.browser().copy();
        Browser other = loggedIn(a);
        assertThat(a.browser().refresh().statusCode()).isEqualTo(200);

        HttpResponse<String> reuse = attacker.refresh();
        assertThat(reuse.statusCode()).isEqualTo(401);
        assertThat(reuse.body()).isEqualTo(UNAUTHORIZED);
        assertClearedCookie(reuse);
        // 失効はロールバックされずに残る
        assertThat(activeIn(a.browser().refreshToken)).isZero();
        // 正規の利用者が持つ最新のトークンも使えない
        assertThat(a.browser().refresh().statusCode()).isEqualTo(401);
        // ほかの端末の系列は残る
        assertThat(other.refresh().statusCode()).isEqualTo(200);
    }

    // T5
    @Test
    void Cookieが無いか知らない値か期限切れのrefreshは401でCookieを消す() throws Exception {
        HttpResponse<String> none = browser().refresh();
        assertThat(none.statusCode()).isEqualTo(401);
        assertThat(none.body()).isEqualTo(UNAUTHORIZED);
        assertClearedCookie(none);

        Browser unknown = browser();
        unknown.refreshToken = "unknown-token";
        assertThat(unknown.refresh().statusCode()).isEqualTo(401);

        Account a = signedUp();
        clock.advance(Duration.ofDays(7));
        HttpResponse<String> expired = a.browser().refresh();
        assertThat(expired.statusCode()).isEqualTo(401);
        assertClearedCookie(expired);
    }

    // T6
    @Test
    void ログアウトするとCookieを消しそのリフレッシュトークンは使えずほかの端末は続く() throws Exception {
        Account a = signedUp();
        Browser before = a.browser().copy();
        Browser other = loggedIn(a);

        HttpResponse<String> res = a.browser().logout();
        assertThat(res.statusCode()).isEqualTo(204);
        assertClearedCookie(res);
        assertThat(a.browser().refreshToken).isNull();
        assertThat(before.refresh().statusCode()).isEqualTo(401);
        assertThat(other.refresh().statusCode()).isEqualTo(200);
        assertThat(other.get("/api/auth/me").statusCode()).isEqualTo(200);
        // 発行済みのアクセストークンは期限まで使え、期限が過ぎると使えない（文書の「ログインの方式」のとおり）
        assertThat(before.get("/api/auth/me").statusCode()).isEqualTo(200);
        clock.advance(Duration.ofMinutes(5).plusSeconds(1));
        assertThat(before.get("/api/auth/me").statusCode()).isEqualTo(401);
    }

    // T6
    @Test
    void アクセストークンの期限が切れていてもログアウトできる() throws Exception {
        Account a = signedUp();
        Browser before = a.browser().copy();
        clock.advance(Duration.ofMinutes(10));
        assertThat(a.browser().logout().statusCode()).isEqualTo(204);
        assertThat(before.refresh().statusCode()).isEqualTo(401);
    }

    // T6
    @Test
    void アクセストークンが無いか正しくないログアウトは401() throws Exception {
        HttpResponse<String> res = browser().logout();
        assertThat(res.statusCode()).isEqualTo(401);
        assertThat(res.body()).isEqualTo(UNAUTHORIZED);

        Account a = signedUp();
        Browser forged = a.browser().copy();
        forged.accessToken = sign(MacAlgorithm.HS256, "another-secret-key-for-jwt-32by!", claims(a.id()).build());
        assertThat(forged.logout().statusCode()).isEqualTo(401);
        // 系列は失効していない
        assertThat(a.browser().refresh().statusCode()).isEqualTo(200);
    }

    // T9
    @Test
    void 同じリフレッシュトークンのrefreshが同時に届くと成功は1件だけで系列は失効する() throws Exception {
        for (int i = 0; i < 5; i++) {
            Account a = signedUp();
            Browser b1 = a.browser().copy();
            Browser b2 = a.browser().copy();
            CountDownLatch start = new CountDownLatch(1);
            CompletableFuture<Integer> f1 = CompletableFuture.supplyAsync(() -> refreshAfter(start, b1));
            CompletableFuture<Integer> f2 = CompletableFuture.supplyAsync(() -> refreshAfter(start, b2));
            start.countDown();
            assertThat(List.of(f1.get(), f2.get())).containsExactlyInAnyOrder(200, 401);
            // 遅れた方は再使用として扱われ、勝った方の新しいトークンも失効する
            Browser winner = b1.refreshToken != null ? b1 : b2;
            assertThat(winner.refresh().statusCode()).isEqualTo(401);
        }
    }

    // R-1
    @Test
    void refreshの途中でログアウトしても作り直したトークンまで失効する() throws Exception {
        Account a = signedUp();
        Browser refreshing = a.browser().copy();
        // refreshは古いトークンの行をロックした後、新しい行の外部キーの確認でusersの行を待つ
        var res = HeldTransaction.releaseAfterBothWait(dataSource,
                "SELECT id FROM users WHERE id = ? FOR UPDATE", new Object[] {a.id()},
                refreshing::refresh, a.browser()::logout);

        assertThat(res.first().statusCode()).isEqualTo(200);
        assertRefreshCookie(res.first());
        assertThat(res.second().statusCode()).isEqualTo(204);
        assertClearedCookie(res.second());
        // 古い行と作り直した行の2つとも失効している
        assertThat(countTokens(a.id())).isEqualTo(2);
        assertThat(activeIn(refreshing.refreshToken)).isZero();
        assertThat(refreshing.refresh().statusCode()).isEqualTo(401);
    }

    // R-2
    @Test
    void ログアウトの途中で届いたrefreshは401で新しいトークンを作らない() throws Exception {
        Account a = signedUp();
        Browser refreshing = a.browser().copy();
        String token = refreshing.refreshToken;
        var res = HeldTransaction.releaseAfterBothWait(dataSource,
                "SELECT id FROM refresh_tokens WHERE token_hash = ? FOR UPDATE", new Object[] {RefreshTokenService.hash(token)},
                a.browser()::logout, refreshing::refresh);

        assertThat(res.first().statusCode()).isEqualTo(204);
        assertThat(res.second().statusCode()).isEqualTo(401);
        assertClearedCookie(res.second());
        assertThat(countTokens(a.id())).isEqualTo(1);
        assertThat(activeIn(token)).isZero();
    }

    long countTokens(long userId) {
        return jdbc.queryForObject("SELECT count(*) FROM refresh_tokens WHERE user_id = ?", Long.class, userId);
    }

    static int refreshAfter(CountDownLatch start, Browser b) {
        try {
            start.await();
            return b.refresh().statusCode();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    // T8
    @Test
    void 応答にXSS対策のヘッダーが付く() throws Exception {
        Account a = signedUp();
        for (HttpResponse<String> res : List.of(a.browser().get("/api/auth/me"), browser().get("/api/auth/me"),
                browser().get("/api/health"), browser().refresh())) {
            var h = res.headers();
            assertThat(h.firstValue("Content-Security-Policy")).as(res.uri().toString())
                    .hasValue("default-src 'none'; frame-ancestors 'none'");
            assertThat(h.firstValue("X-Content-Type-Options")).hasValue("nosniff");
            assertThat(h.firstValue("X-Frame-Options")).hasValue("DENY");
            assertThat(h.firstValue("Referrer-Policy")).hasValue("no-referrer");
            assertThat(h.firstValue("Cache-Control").orElse("")).contains("no-store");
        }
    }

    // 以下は登録・ログインの入力のルール（Issue #9から引き継ぐ）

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
        assertThat(Browser.setCookie(both, AuthController.REFRESH_COOKIE)).isNull();
    }

    /** 254文字のメールアドレス（ローカル部64文字、ドメインのラベル63文字まで）。 */
    static String email254(String prefix) {
        String local = (prefix + "a".repeat(64)).substring(0, 64);
        return local + "@" + "b".repeat(63) + "." + "c".repeat(63) + "." + "d".repeat(57) + ".com";
    }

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
        assertRejected(signup(ok, PASSWORD, newHandle(), "\u00A0\u200B"), "displayName");
        assertRejected(signup(ok, PASSWORD, newHandle(), "一行目\n二行目"), "displayName");

        HttpResponse<String> missing = browser().post("/api/auth/signup", "{}");
        assertThat(missing.statusCode()).isEqualTo(400);
        assertThat(missing.body()).contains("\"field\":\"email\"").contains("\"field\":\"password\"")
                .contains("\"field\":\"handle\"").contains("\"field\":\"displayName\"");

        assertThat(jdbc.queryForObject("SELECT count(*) FROM users WHERE email = ?", Long.class, ok)).isZero();
    }

    /** 同じ内容の登録を2つ同時に送り、状態コードを返す。 */
    List<Integer> signupConcurrently(String json1, String json2) throws Exception {
        Browser b1 = browser();
        Browser b2 = browser();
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

    @Test
    void メールアドレスが違う場合とパスワードが違う場合は同じ401を返す() throws Exception {
        Account a = signedUp();
        HttpResponse<String> wrongEmail = browser().post("/api/auth/login", loginJson("no-" + a.email(), PASSWORD));
        HttpResponse<String> wrongPassword = browser().post("/api/auth/login", loginJson(a.email(), PASSWORD + "x"));
        assertThat(wrongEmail.statusCode()).isEqualTo(401);
        assertThat(wrongPassword.statusCode()).isEqualTo(401);
        assertThat(wrongEmail.body()).isEqualTo(LOGIN_FAILED);
        assertThat(wrongPassword.body()).isEqualTo(LOGIN_FAILED);
        assertThat(Browser.setCookie(wrongPassword, AuthController.REFRESH_COOKIE)).isNull();
    }

    HttpResponse<String> login(String email, String password) throws Exception {
        return browser().post("/api/auth/login", loginJson(email, password));
    }

    void failLogins(String email, int times) throws Exception {
        for (int i = 0; i < times; i++) {
            HttpResponse<String> res = login(email, "wrong_pass" + i);
            assertThat(res.statusCode()).as((i + 1) + "回目").isEqualTo(401);
            assertThat(res.body()).isEqualTo(LOGIN_FAILED);
        }
    }

    static final String LOGIN_BLOCKED = "{\"message\":\"ログインの失敗が続いたため、しばらくログインできません。"
            + "15分ほどたってからもう一度お試しください\",\"errors\":[]}";

    void assertBlocked(HttpResponse<String> res) {
        assertThat(res.statusCode()).isEqualTo(429);
        assertThat(res.body()).isEqualTo(LOGIN_BLOCKED);
        assertThat(Browser.setCookie(res, AuthController.REFRESH_COOKIE)).isNull();
    }

    @Test
    void ログインに5回続けて失敗すると正しいパスワードでも15分断りほかの人とログイン中の端末は使える() throws Exception {
        Account a = signedUp();
        Account other = signedUp();
        // 大文字と小文字が違っても、同じメールアドレスとして数える
        failLogins(a.email().toUpperCase(), 2);
        failLogins(a.email(), 3);

        assertBlocked(login(a.email(), PASSWORD));
        assertThat(login(other.email(), PASSWORD).statusCode()).isEqualTo(200);
        assertThat(a.browser().refresh().statusCode()).isEqualTo(200);

        // 断っている間の試行は、時間を延ばさない
        clock.advance(Duration.ofMinutes(15).minusSeconds(1));
        assertBlocked(login(a.email(), PASSWORD));
        clock.advance(Duration.ofSeconds(1));
        assertThat(login(a.email(), PASSWORD).statusCode()).isEqualTo(200);
    }

    @Test
    void ログインに成功すると失敗の回数は0に戻る() throws Exception {
        Account a = signedUp();
        failLogins(a.email(), 4);
        assertThat(login(a.email(), PASSWORD).statusCode()).isEqualTo(200);
        failLogins(a.email(), 4);
        assertThat(login(a.email(), PASSWORD).statusCode()).isEqualTo(200);
    }

    @Test
    void 登録の無いメールアドレスのログインも同じ回数で同じ応答になる() throws Exception {
        String unknown = newHandle() + "@example.com";
        failLogins(unknown, 5);
        assertBlocked(login(unknown, PASSWORD));
    }

    @Test
    void 誤ったログインが同時に10件届いても照合するのは5件だけ() throws Exception {
        String email = signedUp().email();
        assertOnlyFiveTried(email);
        // 期限切れの行が残っていて、掃除と数え直しが重なる場合
        clock.advance(Duration.ofMinutes(15));
        assertOnlyFiveTried(email);
    }

    void assertOnlyFiveTried(String email) {
        CountDownLatch start = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(10)) {
            List<CompletableFuture<Integer>> all = IntStream.range(0, 10).mapToObj(i -> CompletableFuture.supplyAsync(() -> {
                try {
                    start.await();
                    return login(email, "wrong_pass" + i).statusCode();
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            }, pool)).toList();
            start.countDown();
            assertThat(all.stream().map(CompletableFuture::join))
                    .containsExactlyInAnyOrder(401, 401, 401, 401, 401, 429, 429, 429, 429, 429);
        }
    }

    @Test
    void 形式の違うメールアドレスとNULを含むパスワードでのログインは401() throws Exception {
        Account a = signedUp();
        String nulPassword = loginJson(a.email(), PASSWORD + "NUL").replace("NUL", "\\u0000");
        for (String body : List.of(loginJson("not-an-email", PASSWORD), nulPassword)) {
            HttpResponse<String> res = browser().post("/api/auth/login", body);
            assertThat(res.statusCode()).isEqualTo(401);
            assertThat(res.body()).isEqualTo(LOGIN_FAILED);
        }
    }

    @Test
    void 長すぎるパスワードや全角のパスワードでのログインは401で空と欠けは400() throws Exception {
        Account a = signedUp();
        for (String password : List.of("a".repeat(73), "あ".repeat(25), "a".repeat(1000))) {
            HttpResponse<String> res = browser().post("/api/auth/login", loginJson(a.email(), password));
            assertThat(res.statusCode()).isEqualTo(401);
            assertThat(res.body()).isEqualTo(LOGIN_FAILED);
        }
        assertRejected(browser().post("/api/auth/login", loginJson(a.email(), "")), "password");
        assertRejected(browser().post("/api/auth/login", loginJson("", PASSWORD)), "email");
        assertRejected(browser().post("/api/auth/login", "{}"), "email");
        assertRejected(browser().post("/api/auth/login", loginJson(email254("x").replace(".com", "d.com"), PASSWORD)), "email");
    }
}
