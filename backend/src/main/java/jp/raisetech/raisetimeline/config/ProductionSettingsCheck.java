package jp.raisetech.raisetimeline.config;

import java.util.ArrayList;
import java.util.List;
import org.springframework.beans.factory.config.BeanFactoryPostProcessor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;

/**
 * 本番で必要な値がそろっているかを、DBにつなぐ前に確かめる。足りなければ、名前だけを挙げて起動を止める。
 * 確かめないと、値の無い${DB_PASSWORD}などがそのままの文字で使われ、原因の分かりにくい接続の失敗になる。
 */
@Configuration(proxyBeanMethods = false)
@Profile("prod")
public class ProductionSettingsCheck {

    /** application-prod.ymlとapplication.ymlが読む環境変数のうち、既定値の無いもの。 */
    private static final List<String> REQUIRED =
            List.of("DB_HOST", "DB_NAME", "DB_USERNAME", "DB_PASSWORD", "APP_JWT_SECRET", "APP_INVITE_CODE");

    /** Beanを作る前に動かすため、BeanFactoryPostProcessorにする。 */
    @Bean
    static BeanFactoryPostProcessor requiredSettings(Environment env) {
        return beanFactory -> {
            List<String> names = new ArrayList<>(REQUIRED);
            // @ConditionalOnPropertyが大文字と小文字を区別しないため、合わせる
            if ("s3".equalsIgnoreCase(env.getProperty("app.images.storage"))) {
                names.add("APP_IMAGES_S3_BUCKET");
            }
            List<String> missing = names.stream().filter(name -> isBlank(env.getProperty(name))).toList();
            if (!missing.isEmpty()) {
                throw new IllegalStateException("環境変数を設定してください: " + String.join("、", missing));
            }
        };
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}
