package jp.raisetech.raisetimeline.error;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpRequest.BodyPublisher;
import java.net.http.HttpRequest.BodyPublishers;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;

/** JSONの本文の上限を、ログインしていなくても呼べるログインのAPIで確かめる。画像の投稿が通ることはImageApiTestが確かめる。 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "server.address=127.0.0.1")
@Import(TestcontainersConfiguration.class)
class JsonBodyLimitApiTest {

    static final String TOO_LARGE = "{\"message\":\"送信した内容が大きすぎます\",\"errors\":[]}";

    @LocalServerPort
    int port;

    final HttpClient client = HttpClient.newHttpClient();

    /** 後ろを空白で埋めて、指定したバイト数にしたログインの本文。 */
    static byte[] login(int bytes) {
        String json = "{\"email\":\"limit@example.com\",\"password\":\"pass_word1\"}";
        return (json + " ".repeat(bytes - json.length())).getBytes(StandardCharsets.UTF_8);
    }

    HttpResponse<String> send(BodyPublisher body) throws Exception {
        return client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/auth/login"))
                .header("Content-Type", "application/json").POST(body).build(), HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void JSONは16KBちょうどまで受け付け1バイトでも超えると413を返す() throws Exception {
        // 登録の無いメールアドレスのため、読めれば401になる
        assertThat(send(BodyPublishers.ofByteArray(login(16_384))).statusCode()).isEqualTo(401);
        HttpResponse<String> over = send(BodyPublishers.ofByteArray(login(16_385)));
        assertThat(over.statusCode()).isEqualTo(413);
        assertThat(over.body()).isEqualTo(TOO_LARGE);
    }

    @Test
    void 長さを知らせずに送っても読んだ量で断る() throws Exception {
        // 長さの分からない本文は、Content-Lengthの無い分割の形（chunked）で送られる
        assertThat(send(BodyPublishers.ofInputStream(() -> new ByteArrayInputStream(login(16_384)))).statusCode()).isEqualTo(401);
        HttpResponse<String> over = send(BodyPublishers.ofInputStream(() -> new ByteArrayInputStream(login(1_000_000))));
        assertThat(over.statusCode()).isEqualTo(413);
        assertThat(over.body()).isEqualTo(TOO_LARGE);
    }
}
