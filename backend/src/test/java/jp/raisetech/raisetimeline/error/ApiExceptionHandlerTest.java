package jp.raisetech.raisetimeline.error;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.List;
import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/**
 * エラーの応答が共通の形になるかを、実際のサーバーに送って確かめる。
 * 413はmultipartの解析で起きるため、MockMvcではなく本物のリクエストで確かめる。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "server.address=127.0.0.1")
@Import({TestcontainersConfiguration.class, ApiExceptionHandlerTest.TestController.class, ApiExceptionHandlerTest.TestSecurity.class})
@ExtendWith(OutputCaptureExtension.class)
class ApiExceptionHandlerTest {

    @LocalServerPort
    int port;

    final HttpClient client = HttpClient.newHttpClient();

    record Body(@NotBlank(message = "入力してください") String name) {}

    /** テストの受け口（/test/**）だけ、ログインとCSRFトークンなしで呼べるようにする。 */
    @TestConfiguration(proxyBeanMethods = false)
    static class TestSecurity {

        @Bean
        @Order(Ordered.HIGHEST_PRECEDENCE)
        SecurityFilterChain testEndpoints(HttpSecurity http) throws Exception {
            return http.securityMatcher("/test/**")
                    .authorizeHttpRequests(a -> a.anyRequest().permitAll())
                    .csrf(c -> c.disable())
                    .build();
        }
    }

    /** テストのためだけの受け口。 */
    @RestController
    static class TestController {

        @PostMapping("/test/validate")
        void validate(@Valid @RequestBody Body body) {}

        @GetMapping("/test/conflict")
        void conflict() {
            throw new ApiException(HttpStatus.CONFLICT, "登録済みです",
                    List.of(new ErrorResponse.FieldError("email", "このメールアドレスは登録済みです")));
        }

        @GetMapping("/test/unexpected")
        void unexpected() {
            throw new IllegalStateException("内部の秘密の詳細");
        }

        @PostMapping("/test/upload")
        void upload(@RequestParam("files") List<MultipartFile> files) {}

        @GetMapping("/test/param")
        void param(@RequestParam("n") int n) {}

        /** Spring MVCの外（Tomcat）でエラーにされた場合と同じく、/error へ回す。 */
        @GetMapping("/test/send-error")
        void sendError(HttpServletResponse response) throws IOException {
            response.sendError(400);
        }
    }

    HttpResponse<String> send(HttpRequest.Builder b) throws IOException, InterruptedException {
        return client.send(b.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    }

    URI uri(String path) {
        return URI.create("http://127.0.0.1:" + port + path);
    }

    @Test
    void 入力の検証に失敗すると400と項目ごとの理由を返す() throws Exception {
        HttpResponse<String> res = send(HttpRequest.newBuilder(uri("/test/validate"))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("{\"name\":\"\"}")));
        assertThat(res.statusCode()).isEqualTo(400);
        assertThat(res.body()).isEqualTo(
                "{\"message\":\"入力内容を確かめてください\",\"errors\":[{\"field\":\"name\",\"message\":\"入力してください\"}]}");
    }

    @Test
    void 形の壊れたJSONは400を返す() throws Exception {
        HttpResponse<String> res = send(HttpRequest.newBuilder(uri("/test/validate"))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("{")));
        assertThat(res.statusCode()).isEqualTo(400);
        assertThat(res.body()).isEqualTo("{\"message\":\"リクエストの形が正しくありません\",\"errors\":[]}");
    }

    @Test
    void 存在しないパスは404を共通の形で返す() throws Exception {
        // /api の存在しないパスは、未ログインなら先に401になる（AuthApiTestで確かめる）
        HttpResponse<String> res = send(HttpRequest.newBuilder(uri("/test/no-such-path")).GET());
        assertThat(res.statusCode()).isEqualTo(404);
        assertThat(res.body()).isEqualTo("{\"message\":\"見つかりません\",\"errors\":[]}");
    }

    @Test
    void 許されないメソッドは405とAllowヘッダーを返す() throws Exception {
        HttpResponse<String> res = send(HttpRequest.newBuilder(uri("/test/conflict")).DELETE());
        assertThat(res.statusCode()).isEqualTo(405);
        assertThat(res.headers().firstValue("Allow")).hasValue("GET");
        assertThat(res.body()).isEqualTo("{\"message\":\"この操作はできません\",\"errors\":[]}");
    }

    @Test
    void 対応していないContentTypeは415を返す() throws Exception {
        HttpResponse<String> res = send(HttpRequest.newBuilder(uri("/test/validate"))
                .header("Content-Type", "text/plain")
                .POST(HttpRequest.BodyPublishers.ofString("x")));
        assertThat(res.statusCode()).isEqualTo(415);
        assertThat(res.body()).isEqualTo("{\"message\":\"対応していない形式です\",\"errors\":[]}");
    }

    @Test
    void パラメーターの不足と型の違いは400を返す() throws Exception {
        assertThat(send(HttpRequest.newBuilder(uri("/test/param")).GET()).statusCode()).isEqualTo(400);
        HttpResponse<String> res = send(HttpRequest.newBuilder(uri("/test/param?n=abc")).GET());
        assertThat(res.statusCode()).isEqualTo(400);
        assertThat(res.body()).isEqualTo("{\"message\":\"リクエストの形が正しくありません\",\"errors\":[]}");
    }

    @Test
    void SpringMVCの外で起きたエラーも共通の形で返す() throws Exception {
        HttpResponse<String> res = send(HttpRequest.newBuilder(uri("/test/send-error")).GET());
        assertThat(res.statusCode()).isEqualTo(400);
        assertThat(res.body()).isEqualTo("{\"message\":\"リクエストの形が正しくありません\",\"errors\":[]}");
    }

    @Test
    void ApiExceptionは指定した状態コードと項目を返す() throws Exception {
        HttpResponse<String> res = send(HttpRequest.newBuilder(uri("/test/conflict")).GET());
        assertThat(res.statusCode()).isEqualTo(409);
        assertThat(res.body()).isEqualTo(
                "{\"message\":\"登録済みです\",\"errors\":[{\"field\":\"email\",\"message\":\"このメールアドレスは登録済みです\"}]}");
    }

    @Test
    void 想定外の例外は500を返し内部の詳細は応答に出さずログに残す(CapturedOutput output) throws Exception {
        HttpResponse<String> res = send(HttpRequest.newBuilder(uri("/test/unexpected")).GET());
        assertThat(res.statusCode()).isEqualTo(500);
        assertThat(res.body()).isEqualTo("{\"message\":\"サーバーでエラーが起きました\",\"errors\":[]}");
        assertThat(output.getOut()).contains("内部の秘密の詳細");
    }

    @Test
    void 画像1枚が5MBを超えると413を返す() throws Exception {
        HttpResponse<String> res = send(multipart(List.of(5 * 1024 * 1024 + 1)));
        assertThat(res.statusCode()).isEqualTo(413);
        assertThat(res.body()).isEqualTo("{\"message\":\"画像は1枚5MBまで、全体で25MBまでです\",\"errors\":[]}");
    }

    @Test
    void 全体が25MBを超えると413を返す() throws Exception {
        int fourMb = 4 * 1024 * 1024;
        HttpResponse<String> res = send(multipart(List.of(fourMb, fourMb, fourMb, fourMb, fourMb, fourMb, fourMb)));
        assertThat(res.statusCode()).isEqualTo(413);
    }

    @Test
    void 上限以内の画像は受け付ける() throws Exception {
        HttpResponse<String> res = send(multipart(List.of(5 * 1024 * 1024)));
        assertThat(res.statusCode()).isEqualTo(200);
    }

    HttpRequest.Builder multipart(List<Integer> sizes) throws IOException {
        String boundary = "testboundary";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (int i = 0; i < sizes.size(); i++) {
            out.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"files\"; filename=\"f" + i
                    + ".png\"\r\nContent-Type: image/png\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            out.write(new byte[sizes.get(i)]);
            out.write("\r\n".getBytes(StandardCharsets.UTF_8));
        }
        out.write(("--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        return HttpRequest.newBuilder(uri("/test/upload"))
                .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .POST(HttpRequest.BodyPublishers.ofByteArray(out.toByteArray()));
    }
}
