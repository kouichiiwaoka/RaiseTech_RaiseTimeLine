package jp.raisetech.raisetimeline.image;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;

/** 画像の保存先をS3にする設定（app.images.storage=s3）。 */
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "app.images.storage", havingValue = "s3")
public class S3ImageConfig {

    /** 認証情報はSDKの標準の探し方に任せる。ECSではタスクロールになり、アクセスキーを渡さずに済む。 */
    @Bean
    S3Client s3Client(@Value("${app.images.s3.region}") String region) {
        return S3Client.builder().region(Region.of(region)).build();
    }

    @Bean
    S3ImageStorage s3ImageStorage(S3Client s3Client, @Value("${app.images.s3.bucket}") String bucket) {
        if (bucket.isBlank()) {
            throw new IllegalStateException("app.images.s3.bucketにバケット名を設定してください");
        }
        return new S3ImageStorage(s3Client, bucket);
    }
}
