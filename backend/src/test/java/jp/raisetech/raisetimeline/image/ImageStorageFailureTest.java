package jp.raisetech.raisetimeline.image;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doCallRealMethod;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;

import java.io.IOException;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import jp.raisetech.raisetimeline.auth.Browser;
import jp.raisetech.raisetimeline.auth.Browser.Part;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

/** 保存先の失敗（保存できない・消せない）でも、DBとファイルが食い違わないことを確かめる（#11）。 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "server.address=127.0.0.1")
@Import(TestcontainersConfiguration.class)
class ImageStorageFailureTest {

    @LocalServerPort
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @MockitoSpyBean
    LocalImageStorage storage;

    @Value("${app.images.local-dir}")
    Path dir;

    @AfterEach
    void restore() {
        reset(storage);
    }

    Browser signedUp() throws Exception {
        String handle = "f" + (System.nanoTime() % 1_000_000);
        Browser b = new Browser(port);
        assertThat(b.post("/api/auth/signup", "{\"email\":\"" + handle + "@example.com\",\"password\":\"pass_word1\","
                + "\"handle\":\"" + handle + "\",\"displayName\":\"表示\"}").statusCode()).isEqualTo(201);
        return b;
    }

    Set<String> files() throws IOException {
        if (!Files.exists(dir)) {
            return Set.of();
        }
        try (Stream<Path> s = Files.list(dir)) {
            return s.map(p -> p.getFileName().toString()).collect(Collectors.toSet());
        }
    }

    static List<Part> twoImages() {
        return List.of(Part.text("body", "保存の失敗"),
                new Part("images", "a.png", "image/png", TestImages.png(4, 4)),
                new Part("images", "b.png", "image/png", TestImages.png(5, 5)));
    }

    @Test
    void 二枚目の保存に失敗したら一枚目のファイルも消して500() throws Exception {
        Browser b = signedUp();
        long posts = jdbc.queryForObject("SELECT count(*) FROM posts", Long.class);
        Set<String> before = files();
        // 1枚目は本当に保存し、2枚目で失敗させる
        doCallRealMethod().doThrow(new IOException("テストの失敗")).when(storage).save(anyString(), any());

        HttpResponse<String> res = b.postMultipart("/api/posts", twoImages());
        assertThat(res.statusCode()).isEqualTo(500);
        assertThat(res.body()).doesNotContain("テストの失敗");
        assertThat(files()).isEqualTo(before);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM posts", Long.class)).isEqualTo(posts);
    }

    @Test
    void 書き込みの途中で失敗しても書きかけのファイルを残さない() throws Exception {
        Browser b = signedUp();
        Set<String> before = files();
        // 書きかけのファイルを作ってから失敗する
        org.mockito.Mockito.doAnswer(inv -> {
            Files.write(dir.resolve((String) inv.getArgument(0)), new byte[] {1});
            throw new IOException("書き込みの途中の失敗");
        }).when(storage).save(anyString(), any());

        assertThat(b.postMultipart("/api/posts", twoImages()).statusCode()).isEqualTo(500);
        assertThat(files()).isEqualTo(before);
    }

    @Test
    void ファイルを消せなくても投稿の削除は204() throws Exception {
        Browser b = signedUp();
        HttpResponse<String> created = b.postMultipart("/api/posts", twoImages());
        assertThat(created.statusCode()).isEqualTo(201);
        long id = ImageApiTest.postId(created.body());
        doThrow(new IOException("消せない")).when(storage).delete(anyString());

        assertThat(b.delete("/api/posts/" + id).statusCode()).isEqualTo(204);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM posts WHERE id = ?", Long.class, id)).isZero();
    }
}
