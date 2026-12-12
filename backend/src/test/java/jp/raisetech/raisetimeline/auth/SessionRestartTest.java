package jp.raisetech.raisetimeline.auth;

import static org.assertj.core.api.Assertions.assertThat;

import jp.raisetech.raisetimeline.RaiseTimeLineApplication;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * APIを再起動してもログインが続くことを確かめる（Issue #9の完了条件）。
 * 同じ使い捨てのDBにつないだまま、アプリを止めて起動し直し、同じCookieで自分の情報を取る。
 */
class SessionRestartTest {

    static final PostgreSQLContainer DB = new PostgreSQLContainer(DockerImageName.parse("postgres:18.7"));

    @BeforeAll
    static void startDb() {
        DB.start();
    }

    @AfterAll
    static void stopDb() {
        DB.stop();
    }

    static ConfigurableApplicationContext startApp() {
        return new SpringApplicationBuilder(RaiseTimeLineApplication.class).run(
                "--server.port=0",
                "--server.address=127.0.0.1",
                "--spring.datasource.url=" + DB.getJdbcUrl(),
                "--spring.datasource.username=" + DB.getUsername(),
                "--spring.datasource.password=" + DB.getPassword());
    }

    static int port(ConfigurableApplicationContext app) {
        return Integer.parseInt(app.getEnvironment().getProperty("local.server.port"));
    }

    @Test
    void 再起動した後も同じCookieでログインが続く() throws Exception {
        Browser b;
        try (ConfigurableApplicationContext first = startApp()) {
            b = new Browser(port(first));
            String json = "{\"email\":\"restart@example.com\",\"password\":\"pass_word1\",\"handle\":\"restart\",\"displayName\":\"x\"}";
            assertThat(b.postWithCsrf("/api/auth/signup", json).statusCode()).isEqualTo(201);
        }
        try (ConfigurableApplicationContext second = startApp()) {
            Browser after = new Browser(port(second));
            after.cookies.putAll(b.cookies);
            var res = after.get("/api/auth/me");
            assertThat(res.statusCode()).isEqualTo(200);
            assertThat(res.body()).contains("\"handle\":\"restart\"");
        }
    }
}
