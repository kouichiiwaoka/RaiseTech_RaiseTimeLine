package jp.raisetech.raisetimeline.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;

import com.zaxxer.hikari.HikariConfig;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.logging.LoggingSystem;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.StandardEnvironment;

/**
 * プロファイルごとの設定の値と、本番で必要な値の確認。アプリの部品は起動せず、設定ファイルだけを読む。
 * 環境変数の代わりに、同じ名前の起動の引数で値を渡す。
 */
class ProfileSettingsUnitTest {

    static final Map<String, String> REQUIRED = Map.of(
            "APP_INVITE_CODE", "DummyInviteCode1",
            "DB_HOST", "db.example.com",
            "DB_NAME", "timeline",
            "DB_USERNAME", "app_user",
            "DB_PASSWORD", "dummy-password",
            "APP_JWT_SECRET", "ZHVtbXktc2VjcmV0LWZvci10ZXN0LTMyLWJ5dGVzLWxvbmc=",
            "APP_IMAGES_S3_BUCKET", "dummy-bucket");

    static ConfigurableApplicationContext load(String profile, Map<String, String> values) {
        List<String> args = new ArrayList<>();
        if (profile != null) {
            args.add("--spring.profiles.active=" + profile);
        }
        values.forEach((name, value) -> args.add("--" + name + "=" + value));
        return keepingLogging(() -> new SpringApplicationBuilder(ProductionSettingsCheck.class)
                .web(WebApplicationType.NONE)
                // 実行する人のシェルにAPP_JWT_SECRETなどがあっても、結果を変えない
                .initializers(c -> c.getEnvironment().getPropertySources()
                        .remove(StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME))
                .run(args.toArray(String[]::new)));
    }

    /**
     * ログの設定を動かさずに起動する。ログの設定はJVMに1つのため、動かすとほかのテストの出力が本番の形に変わる。
     * Spring Bootは、動かさなくてもログの設定をシステムプロパティに書くため、足された分も消す。
     */
    static ConfigurableApplicationContext keepingLogging(Supplier<ConfigurableApplicationContext> start) {
        Set<String> names = System.getProperties().stringPropertyNames();
        String before = System.setProperty(LoggingSystem.SYSTEM_PROPERTY, LoggingSystem.NONE);
        try {
            return start.get();
        } finally {
            System.getProperties().stringPropertyNames().stream()
                    .filter(name -> !names.contains(name)).forEach(System::clearProperty);
            if (before != null) {
                System.setProperty(LoggingSystem.SYSTEM_PROPERTY, before);
            }
        }
    }

    static HikariConfig hikari(ConfigurableEnvironment env) {
        return Binder.get(env).bind("spring.datasource.hikari", Bindable.of(HikariConfig.class)).get();
    }

    @Test
    void 指定が無ければローカルの設定になる() {
        try (ConfigurableApplicationContext app = load(null, Map.of())) {
            ConfigurableEnvironment env = app.getEnvironment();
            assertThat(env.getActiveProfiles()).isEmpty();
            assertThat(env.getDefaultProfiles()).containsExactly("local");
            assertThat(env.getProperty("server.address")).isEqualTo("127.0.0.1");
            assertThat(env.getProperty("server.port")).isEqualTo("8082");
            assertThat(env.getProperty("spring.datasource.url")).isEqualTo("jdbc:postgresql://127.0.0.1:5433/raisetimeline");
            assertThat(env.getProperty("spring.datasource.username")).isEqualTo("raisetimeline");
            assertThat(hikari(env).getDataSourceProperties())
                    .containsEntry("logServerErrorDetail", "false").doesNotContainKey("sslmode");
            assertThat(env.getProperty("app.jwt.require-secret")).isEqualTo("false");
            assertThat(env.getProperty("app.jwt.cookie-secure")).isEqualTo("false");
            assertThat(env.getProperty("app.signup.require-invite-code")).isEqualTo("false");
            assertThat(env.getProperty("app.images.storage")).isEqualTo("local");
            assertThat(env.getProperty("springdoc.api-docs.enabled")).isEqualTo("true");
            assertThat(env.getProperty("springdoc.swagger-ui.enabled")).isEqualTo("true");
            assertThat(env.getProperty("logging.structured.format.console")).isNull();
            assertThat(env.getProperty("logging.structured.format.file")).isEqualTo("logstash");
            assertThat(env.getProperty("logging.pattern.level")).isEqualTo("%5p %kvp{NONE}");
        }
    }

    @Test
    void テストの画像とログは開発用の場所に書かない() {
        try (ConfigurableApplicationContext app = load(null, Map.of())) {
            ConfigurableEnvironment env = app.getEnvironment();
            assertThat(env.getProperty("app.images.local-dir")).isEqualTo("build/test-images");
            assertThat(env.getProperty("logging.file.name")).isEqualTo("build/test-logs/raisetimeline.log");
        }
    }

    @Test
    void 本番の設定になる() {
        try (ConfigurableApplicationContext app = load("prod", REQUIRED)) {
            ConfigurableEnvironment env = app.getEnvironment();
            assertThat(env.getProperty("server.address")).isEqualTo("0.0.0.0");
            assertThat(env.getProperty("server.port")).isEqualTo("8082");
            assertThat(env.getProperty("spring.datasource.url")).isEqualTo("jdbc:postgresql://db.example.com:5432/timeline");
            assertThat(env.getProperty("spring.datasource.username")).isEqualTo("app_user");
            assertThat(env.getProperty("spring.datasource.password")).isEqualTo("dummy-password");
            assertThat(hikari(env).getDataSourceProperties())
                    .containsEntry("logServerErrorDetail", "false")
                    .containsEntry("sslmode", "verify-full")
                    .containsEntry("sslrootcert", "/app/rds-ca.pem");
            assertThat(env.getProperty("app.jwt.require-secret")).isEqualTo("true");
            assertThat(env.getProperty("app.jwt.cookie-secure")).isEqualTo("true");
            assertThat(env.getProperty("app.signup.require-invite-code")).isEqualTo("true");
            assertThat(env.getProperty("app.signup.invite-code")).isEqualTo("DummyInviteCode1");
            assertThat(env.getProperty("app.images.storage")).isEqualTo("s3");
            assertThat(env.getProperty("app.images.s3.bucket")).isEqualTo("dummy-bucket");
            assertThat(env.getProperty("app.images.s3.region")).isEqualTo("ap-northeast-1");
            assertThat(env.getProperty("springdoc.api-docs.enabled")).isEqualTo("false");
            assertThat(env.getProperty("springdoc.swagger-ui.enabled")).isEqualTo("false");
            assertThat(env.getProperty("spring.main.banner-mode")).isEqualTo("off");
            assertThat(env.getProperty("logging.structured.format.console")).isEqualTo("logstash");
            assertThat(env.getProperty("logging.file.name")).isEmpty();
        }
    }

    @Test
    void 本番の画像の保存先とリージョンを環境変数で変えられる() {
        Map<String, String> values = new LinkedHashMap<>(REQUIRED);
        values.put("AWS_REGION", "us-west-2");
        try (ConfigurableApplicationContext app = load("prod", values)) {
            assertThat(app.getEnvironment().getProperty("app.images.s3.region")).isEqualTo("us-west-2");
        }
        // ディレクトリに保存するなら、バケット名は要らない
        values.remove("APP_IMAGES_S3_BUCKET");
        values.put("APP_IMAGES_STORAGE", "local");
        try (ConfigurableApplicationContext app = load("prod", values)) {
            ConfigurableEnvironment env = app.getEnvironment();
            assertThat(env.getProperty("app.images.storage")).isEqualTo("local");
            assertThat(env.getProperty("app.images.local-dir")).isEqualTo("/tmp/raisetimeline-images");
        }
    }

    @Test
    void 本番の設定を読んだ後にログの設定がJVMに残らない() {
        String before = System.getProperty("CONSOLE_LOG_STRUCTURED_FORMAT");
        load("prod", REQUIRED).close();
        assertThat(System.getProperty("CONSOLE_LOG_STRUCTURED_FORMAT")).isEqualTo(before);
    }

    @Test
    void どちらでもないプロファイルではゆるい設定にならない() {
        try (ConfigurableApplicationContext app = load("other", Map.of())) {
            ConfigurableEnvironment env = app.getEnvironment();
            assertThat(env.getProperty("server.address")).isEqualTo("127.0.0.1");
            assertThat(env.getProperty("app.jwt.require-secret")).isEqualTo("true");
            assertThat(env.getProperty("app.jwt.cookie-secure")).isEqualTo("true");
            assertThat(env.getProperty("app.signup.require-invite-code")).isEqualTo("true");
            assertThat(env.getProperty("springdoc.api-docs.enabled")).isEqualTo("false");
            assertThat(env.getProperty("springdoc.swagger-ui.enabled")).isEqualTo("false");
            assertThat(env.getProperty("spring.datasource.url")).isNull();
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"DB_HOST", "DB_NAME", "DB_USERNAME", "DB_PASSWORD", "APP_JWT_SECRET", "APP_INVITE_CODE",
            "APP_IMAGES_S3_BUCKET"})
    void 本番で必要な値が無いか空なら名前だけを挙げて起動しない(String name) {
        Map<String, String> missing = new LinkedHashMap<>(REQUIRED);
        missing.remove(name);
        assertStopped(missing, name);

        Map<String, String> blank = new LinkedHashMap<>(REQUIRED);
        blank.put(name, " ");
        assertStopped(blank, name);
    }

    private static void assertStopped(Map<String, String> values, String name) {
        Throwable failure = catchThrowable(() -> load("prod", values).close());
        assertThat(failure).hasMessageContaining("環境変数を設定してください: " + name);
        assertThat(failure.toString())
                .doesNotContain(REQUIRED.get("DB_PASSWORD"))
                .doesNotContain(REQUIRED.get("APP_JWT_SECRET"))
                .doesNotContain(REQUIRED.get("APP_INVITE_CODE"));
    }
}
