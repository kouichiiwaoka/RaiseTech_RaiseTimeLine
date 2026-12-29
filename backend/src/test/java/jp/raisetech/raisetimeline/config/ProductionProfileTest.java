package jp.raisetech.raisetimeline.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Path;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import jp.raisetech.raisetimeline.RaiseTimeLineApplication;
import jp.raisetech.raisetimeline.auth.Browser;
import jp.raisetech.raisetimeline.image.ImageStorage;
import jp.raisetech.raisetimeline.image.S3ImageStorage;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.testcontainers.lifecycle.Startables;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import org.testcontainers.utility.MountableFile;

/**
 * 本番のプロファイルでアプリ全体を起動し、TLSだけを受けるPostgreSQLにつなぐ。
 * 接続先は、本番と同じ名前の値（DB_HOSTなど）だけで渡す。
 */
class ProductionProfileTest {

    @TempDir
    static Path dir;

    static PostgreSQLContainer db;
    static PostgreSQLContainer wrongName;
    static PostgreSQLContainer plain;

    @BeforeAll
    static void startDb() {
        // 証明書の名前に、テストからつなぐときの名前を入れる
        db = tls("DNS:localhost,IP:127.0.0.1");
        wrongName = tls("DNS:other.example.com");
        plain = new PostgreSQLContainer(DockerImageName.parse("postgres:18.7"));
        // 時間がかかるため、3つを同時に起動する
        Startables.deepStart(db, wrongName, plain).join();
        db.copyFileFromContainer("/var/lib/postgresql/18/docker/ca.crt", dir.resolve("ca.crt").toString());
        wrongName.copyFileFromContainer("/var/lib/postgresql/18/docker/ca.crt", dir.resolve("wrong-name-ca.crt").toString());
    }

    @AfterAll
    static void stopDb() {
        for (PostgreSQLContainer c : new PostgreSQLContainer[] {db, wrongName, plain}) {
            if (c != null) {
                c.stop();
            }
        }
    }

    private static PostgreSQLContainer tls(String names) {
        return new PostgreSQLContainer(DockerImageName.parse("postgres:18.7"))
                .withEnv("TLS_NAMES", names)
                .withCopyFileToContainer(MountableFile.forClasspathResource("tls/enable-tls.sh", 0755),
                        "/docker-entrypoint-initdb.d/enable-tls.sh");
    }

    private static ConfigurableApplicationContext startApp(PostgreSQLContainer target, String caFile, String... replaced) {
        List<String> args = new ArrayList<>(List.of(
                "--spring.profiles.active=prod",
                "--server.port=0",
                // 本番の既定のまま、S3を使う部品も作る。画像は送らないため、AWSにはつながらない
                "--APP_IMAGES_S3_BUCKET=dummy-bucket",
                // つながらない場合に、再試行で30秒待たない
                "--spring.datasource.hikari.connection-timeout=3000"));
        Map.of("DB_HOST", target.getHost(),
                "DB_PORT", String.valueOf(target.getFirstMappedPort()),
                "DB_NAME", target.getDatabaseName(),
                "DB_USERNAME", target.getUsername(),
                "DB_PASSWORD", target.getPassword(),
                "DB_SSL_ROOT_CERT", dir.resolve(caFile).toString(),
                "APP_JWT_SECRET", ProfileSettingsUnitTest.REQUIRED.get("APP_JWT_SECRET"))
                .forEach((name, value) -> args.add("--" + name + "=" + value));
        // 同じ名前の引数が2つあると両方が使われるため、置き換える
        for (String value : replaced) {
            String name = value.substring(0, value.indexOf('=') + 1);
            args.removeIf(arg -> arg.startsWith(name));
            args.add(value);
        }
        // ログの形はコンテナで確かめる
        return ProfileSettingsUnitTest.keepingLogging(
                () -> new SpringApplicationBuilder(RaiseTimeLineApplication.class).run(args.toArray(String[]::new)));
    }

    @Test
    void 必要な値が無ければDBにつなぐ前に名前を挙げて起動しない() {
        assertThatThrownBy(() -> startApp(db, "ca.crt", "--DB_PASSWORD=").close())
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("環境変数を設定してください: DB_PASSWORD");
    }

    @Test
    void TLSでDBにつなぎCookieにSecureを付けAPI仕様書を出さない() throws Exception {
        try (ConfigurableApplicationContext app = startApp(db, "ca.crt")) {
            Boolean encrypted = app.getBean(JdbcTemplate.class)
                    .queryForObject("SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()", Boolean.class);
            assertThat(encrypted).isTrue();

            assertThat(app.getBean(ImageStorage.class)).isInstanceOf(S3ImageStorage.class);
            // ALBのアイドルタイムアウト（60秒）より先にAPIが接続を閉じると、502になることがある
            assertThat(app.getEnvironment().getProperty("server.tomcat.keep-alive-timeout")).isEqualTo("75s");

            Browser browser = new Browser(Integer.parseInt(app.getEnvironment().getProperty("local.server.port")));
            assertThat(browser.get("/api/health").body()).isEqualTo("{\"status\":\"ok\",\"db\":\"ok\"}");
            var signup = browser.post("/api/auth/signup",
                    "{\"email\":\"prod@example.com\",\"password\":\"pass_word1\",\"handle\":\"prod\",\"displayName\":\"x\"}");
            assertThat(signup.statusCode()).isEqualTo(201);
            assertThat(signup.headers().firstValue("Set-Cookie").orElseThrow())
                    .startsWith("refresh_token=").contains("; Secure");

            for (String path : List.of("/v3/api-docs", "/v3/api-docs.yaml", "/v3/api-docs/swagger-config",
                    "/swagger-ui.html", "/swagger-ui/index.html")) {
                assertThat(browser.get(path).statusCode()).as(path).isEqualTo(404);
            }
        }
    }

    @Test
    void 別のCAの証明書なら起動しない() {
        assertThatThrownBy(() -> startApp(db, "wrong-name-ca.crt").close())
                .hasStackTraceContaining("PKIX path");
    }

    @Test
    void 証明書の名前が接続先と違えば起動しない() {
        assertThatThrownBy(() -> startApp(wrongName, "wrong-name-ca.crt").close())
                // ドライバーの文言は実行する環境の言語で変わるため、変わらないクラスの名前で確かめる
                .hasStackTraceContaining("PgjdbcHostnameVerifier");
    }

    @Test
    void TLSを使えないDBなら平文でつながず起動しない() {
        assertThatThrownBy(() -> startApp(plain, "ca.crt").close())
                .rootCause().isInstanceOfSatisfying(SQLException.class, e -> {
                    // 08004は、サーバーがTLSを断ったときの番号。つながらない場合（08001）や、認証の失敗（28P01）と見分ける
                    assertThat(e.getSQLState()).isEqualTo("08004");
                    assertThat(e.getMessage()).contains("SSL");
                });
    }
}
