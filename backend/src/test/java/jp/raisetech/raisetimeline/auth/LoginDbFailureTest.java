package jp.raisetech.raisetimeline.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;

import java.net.http.HttpResponse;
import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import jp.raisetech.raisetimeline.user.UserMapper;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

/** ログインの照合中にDBが使えないとき、ログインの失敗（401）と取り違えず500にする。 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "server.address=127.0.0.1")
@Import(TestcontainersConfiguration.class)
class LoginDbFailureTest {

    @LocalServerPort
    int port;

    @MockitoSpyBean
    UserMapper users;

    @Test
    void DBの障害はログインの失敗ではなく500になる() throws Exception {
        doThrow(new DataAccessResourceFailureException("down")).when(users).findByEmail(anyString());
        HttpResponse<String> res = new Browser(port).postWithCsrf("/api/auth/login",
                "{\"email\":\"someone@example.com\",\"password\":\"pass_word1\"}");
        assertThat(res.statusCode()).isEqualTo(500);
        assertThat(res.body()).isEqualTo("{\"message\":\"サーバーでエラーが起きました\",\"errors\":[]}");
    }
}
