package jp.raisetech.raisetimeline.image;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.InputStream;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import jp.raisetech.raisetimeline.auth.Browser;
import jp.raisetech.raisetimeline.auth.Browser.Part;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.convention.TestBean;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.S3Object;

/** 保存先をS3にしたアプリで、画像の投稿、取得、削除を通す。S3の代わりにs3mockのコンテナを使い、AWSにはつながない。 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"server.address=127.0.0.1", "app.images.storage=s3", "app.images.s3.bucket=" + S3ImageApiTest.BUCKET})
@Import(TestcontainersConfiguration.class)
@Testcontainers
class S3ImageApiTest {

    static final String BUCKET = "test-images";

    @Container
    static final GenericContainer<?> S3 =
            new GenericContainer<>(DockerImageName.parse("adobe/s3mock:5.2.3")).withExposedPorts(9090);

    /** 接続先と認証情報だけを、テスト用に差し替える。 */
    @TestBean
    S3Client s3;

    static S3Client s3() {
        return S3ImageStorageTest.clientFor(S3.getMappedPort(9090));
    }

    @LocalServerPort
    int port;

    @Autowired
    ImageStorage storage;

    @Autowired
    JdbcTemplate jdbc;

    @Value("${app.images.local-dir}")
    Path dir;

    @BeforeAll
    static void createBucket() {
        try (S3Client client = s3()) {
            client.createBucket(b -> b.bucket(BUCKET));
        }
    }

    Set<String> keys() {
        return s3.listObjectsV2(b -> b.bucket(BUCKET)).contents().stream().map(S3Object::key).collect(Collectors.toSet());
    }

    Set<Path> localFiles() throws IOException {
        if (!Files.exists(dir)) {
            return Set.of();
        }
        try (Stream<Path> files = Files.list(dir)) {
            return files.collect(Collectors.toSet());
        }
    }

    @Test
    void 書いた中身をそのまま読み戻せる() throws Exception {
        byte[] data = new byte[6 * 1024 * 1024 + 1];
        new Random(1).nextBytes(data);
        String key = UUID.randomUUID().toString();
        storage.save(key, data);
        try (InputStream in = storage.open(key)) {
            assertThat(Arrays.equals(in.readAllBytes(), data)).isTrue();
        }
        storage.delete(key);
        assertThat(keys()).doesNotContain(key);
    }

    @Test
    void S3に画像を保存し取得し削除する() throws Exception {
        Set<Path> localBefore = localFiles();
        Browser b = new Browser(port);
        String handle = "s" + (System.nanoTime() % 1_000_000);
        assertThat(b.post("/api/auth/signup", "{\"email\":\"" + handle + "@example.com\",\"password\":\"pass_word1\","
                + "\"handle\":\"" + handle + "\",\"displayName\":\"表示\"}").statusCode()).isEqualTo(201);

        HttpResponse<String> created = b.postMultipart("/api/posts", List.of(Part.text("body", "S3への保存"),
                new Part("images", "a.png", "image/png", TestImages.png(30, 20)),
                new Part("images", "b.jpg", "image/jpeg", TestImages.jpeg(8, 6))));
        assertThat(created.statusCode()).isEqualTo(201);
        long postId = ImageApiTest.postId(created.body());
        List<ImageApiTest.Image> images = ImageApiTest.images(created.body());
        List<String> saved = jdbc.queryForList(
                "SELECT storage_key FROM post_images WHERE post_id = ? ORDER BY position", String.class, postId);
        assertThat(saved).hasSize(2);
        assertThat(keys()).containsExactlyInAnyOrderElementsOf(saved);

        HttpResponse<byte[]> got = b.getBytes("/api/images/" + images.get(0).id());
        assertThat(got.statusCode()).isEqualTo(200);
        assertThat(got.headers().firstValue("Content-Type")).hasValue("image/png");
        assertThat(got.body()).isEqualTo(
                s3.getObjectAsBytes(r -> r.bucket(BUCKET).key(saved.get(0))).asByteArray());
        assertThat(ImageApiTest.BufferedImageSize.of(got.body())).isEqualTo(new ImageApiTest.BufferedImageSize(30, 20));

        // S3の画像だけが無くなったら404。投稿の削除は、無い画像があっても残りを消して成功する
        s3.deleteObject(r -> r.bucket(BUCKET).key(saved.get(0)));
        assertThat(b.get("/api/images/" + images.get(0).id()).statusCode()).isEqualTo(404);
        assertThat(b.delete("/api/posts/" + postId).statusCode()).isEqualTo(204);
        assertThat(keys()).isEmpty();
        assertThat(localFiles()).isEqualTo(localBefore);
    }
}
