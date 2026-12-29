package jp.raisetech.raisetimeline.image;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.NoSuchFileException;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.exception.SdkClientException;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.S3Exception;

/**
 * S3の応答の見分けと、保存先の切り替え。S3の代わりに、決めた応答だけを返すサーバーを127.0.0.1に立てる。
 * 保存した中身の読み書きは、S3ImageApiTestで確かめる。
 */
class S3ImageStorageTest {

    static final String KEY = UUID.randomUUID().toString();

    HttpServer server;
    S3Client client;
    S3ImageStorage storage;
    final AtomicInteger requests = new AtomicInteger();
    volatile int status;
    volatile String body = "";

    /** AWSにつながらないよう、接続先と架空の認証情報を必ず渡す。 */
    static S3Client clientFor(int port) {
        return S3Client.builder()
                .endpointOverride(URI.create("http://127.0.0.1:" + port))
                .forcePathStyle(true)
                .region(Region.AP_NORTHEAST_1)
                .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create("dummy", "dummy")))
                .build();
    }

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", exchange -> {
            requests.incrementAndGet();
            exchange.getRequestBody().readAllBytes();
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/xml");
            exchange.sendResponseHeaders(status, bytes.length == 0 ? -1 : bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
        client = clientFor(server.getAddress().getPort());
        storage = new S3ImageStorage(client, "test-bucket");
    }

    @AfterEach
    void stop() {
        client.close();
        server.stop(0);
    }

    void respondError(int errorStatus, String code) {
        status = errorStatus;
        body = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><Error><Code>" + code + "</Code><Message>x</Message></Error>";
    }

    @Test
    void 画像が無ければ無いことを表す例外にする() {
        respondError(404, "NoSuchKey");
        assertThatThrownBy(() -> storage.open(KEY)).isInstanceOf(NoSuchFileException.class).hasMessageContaining(KEY);
    }

    @ParameterizedTest
    @CsvSource({"403,AccessDenied", "404,NoSuchBucket", "500,InternalError"})
    void 権限の誤りなどは画像が無い場合と見分ける(int errorStatus, String code) {
        respondError(errorStatus, code);
        for (ThrowingCallable call : new ThrowingCallable[] {
            () -> storage.save(KEY, new byte[] {1}), () -> storage.open(KEY), () -> storage.delete(KEY)}) {
            assertThatThrownBy(call).isInstanceOf(IOException.class).isNotInstanceOf(NoSuchFileException.class)
                    .cause().isInstanceOfSatisfying(S3Exception.class,
                            e -> assertThat(e.awsErrorDetails().errorCode()).isEqualTo(code));
        }
    }

    @Test
    void S3につながらなければ入出力の例外にする() {
        server.stop(0);
        for (ThrowingCallable call : new ThrowingCallable[] {
            () -> storage.save(KEY, new byte[] {1}), () -> storage.open(KEY), () -> storage.delete(KEY)}) {
            assertThatThrownBy(call).isInstanceOf(IOException.class).isNotInstanceOf(NoSuchFileException.class)
                    .hasCauseInstanceOf(SdkClientException.class);
        }
    }

    @Test
    void UUIDでない鍵はS3に送らず断る() {
        status = 204;
        for (String bad : new String[] {"../x", "/etc/passwd", "a/b", "", KEY + "/..", KEY.toUpperCase(), null}) {
            assertThatThrownBy(() -> storage.save(bad, new byte[] {1})).isInstanceOf(IllegalArgumentException.class);
            assertThatThrownBy(() -> storage.open(bad)).isInstanceOf(IllegalArgumentException.class);
            assertThatThrownBy(() -> storage.delete(bad)).isInstanceOf(IllegalArgumentException.class);
        }
        assertThat(requests).hasValue(0);
        // 正しい鍵なら送る
        assertThatCode(() -> storage.delete(KEY)).doesNotThrowAnyException();
        assertThat(requests).hasValue(1);
    }

    static ApplicationContextRunner app(String storageValue, String bucket) {
        return new ApplicationContextRunner().withUserConfiguration(LocalImageStorage.class, S3ImageConfig.class)
                .withPropertyValues("app.images.storage=" + storageValue, "app.images.local-dir=build/test-images",
                        "app.images.s3.bucket=" + bucket, "app.images.s3.region=ap-northeast-1");
    }

    @Test
    void 設定の値だけで保存先が1つに決まる() {
        app("local", "").run(c -> assertThat(c).getBean(ImageStorage.class).isInstanceOf(LocalImageStorage.class));
        app("s3", "test-bucket").run(c -> assertThat(c).getBean(ImageStorage.class).isInstanceOf(S3ImageStorage.class));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "S4"})
    void 知らない値なら保存先を作らない(String value) {
        app(value, "test-bucket").run(c -> assertThat(c).doesNotHaveBean(ImageStorage.class));
    }

    @ParameterizedTest
    @ValueSource(strings = {"s3", "S3"})
    void S3でバケット名が空なら起動しない(String value) {
        app(value, " ").run(c -> assertThat(c).getFailure().rootCause()
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("app.images.s3.bucket"));
    }
}
