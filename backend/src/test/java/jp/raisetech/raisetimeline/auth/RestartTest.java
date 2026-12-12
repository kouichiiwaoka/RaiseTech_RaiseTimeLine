package jp.raisetech.raisetimeline.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayList;
import java.util.List;
import jp.raisetech.raisetimeline.RaiseTimeLineApplication;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * APIを再起動したときのログインの続き方と、鍵の設定を確かめる。
 * 同じ使い捨てのDBにつないだまま、アプリを止めて起動し直す。
 */
class RestartTest {

    static final PostgreSQLContainer DB = new PostgreSQLContainer(DockerImageName.parse("postgres:18.7"));
    static final String SIGNUP = "{\"email\":\"%s@example.com\",\"password\":\"pass_word1\",\"handle\":\"%s\",\"displayName\":\"x\"}";

    @BeforeAll
    static void startDb() {
        DB.start();
    }

    @AfterAll
    static void stopDb() {
        DB.stop();
    }

    static ConfigurableApplicationContext startApp(String... extra) {
        List<String> args = new ArrayList<>(List.of(
                "--server.port=0",
                "--server.address=127.0.0.1",
                "--spring.datasource.url=" + DB.getJdbcUrl(),
                "--spring.datasource.username=" + DB.getUsername(),
                "--spring.datasource.password=" + DB.getPassword()));
        args.addAll(List.of(extra));
        return new SpringApplicationBuilder(RaiseTimeLineApplication.class).run(args.toArray(String[]::new));
    }

    static int port(ConfigurableApplicationContext app) {
        return Integer.parseInt(app.getEnvironment().getProperty("local.server.port"));
    }

    static Browser restarted(Browser before, ConfigurableApplicationContext app) {
        Browser after = new Browser(port(app));
        after.accessToken = before.accessToken;
        after.refreshToken = before.refreshToken;
        return after;
    }

    @Test
    void 同じ鍵で再起動した後も同じトークンでログインが続く() throws Exception {
        String secret = "--app.jwt.secret=" + AuthApiTest.SECRET_BASE64;
        Browser b;
        try (ConfigurableApplicationContext first = startApp(secret)) {
            b = new Browser(port(first));
            assertThat(b.post("/api/auth/signup", SIGNUP.formatted("restart", "restart")).statusCode()).isEqualTo(201);
        }
        try (ConfigurableApplicationContext second = startApp(secret)) {
            Browser after = restarted(b, second);
            var res = after.get("/api/auth/me");
            assertThat(res.statusCode()).isEqualTo(200);
            assertThat(res.body()).contains("\"handle\":\"restart\"");
            assertThat(after.refresh().statusCode()).isEqualTo(200);
        }
    }

    @Test
    void 鍵が未設定なら起動ごとに変わりアクセストークンは使えなくなるがrefreshで取り直せる() throws Exception {
        Browser b;
        try (ConfigurableApplicationContext first = startApp()) {
            b = new Browser(port(first));
            assertThat(b.post("/api/auth/signup", SIGNUP.formatted("randomkey", "randomkey")).statusCode()).isEqualTo(201);
        }
        try (ConfigurableApplicationContext second = startApp()) {
            Browser after = restarted(b, second);
            assertThat(after.get("/api/auth/me").statusCode()).isEqualTo(401);
            assertThat(after.refresh().statusCode()).isEqualTo(200);
            assertThat(after.get("/api/auth/me").statusCode()).isEqualTo(200);
        }
    }

    @Test
    void 鍵を必須にした設定で鍵が無いか短いと起動しない() {
        assertThatThrownBy(() -> startApp("--app.jwt.require-secret=true").close())
                .hasStackTraceContaining("app.jwt.secret");
        // 31バイトの鍵
        assertThatThrownBy(() -> startApp("--app.jwt.secret=dGVzdC1zZWNyZXQta2V5LWZvci1qd3QtMzJieXRlcw==").close())
                .hasStackTraceContaining("32バイト以上");
    }
}
