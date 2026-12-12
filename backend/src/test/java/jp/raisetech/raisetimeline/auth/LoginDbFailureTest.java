package jp.raisetech.raisetimeline.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;

import java.net.http.HttpResponse;
import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import jp.raisetech.raisetimeline.user.UserMapper;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

/** ログインやrefreshの途中でDBが使えないとき、認証の失敗（401）と取り違えず500にし、途中の書き込みを残さない。 */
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
        HttpResponse<String> res = new Browser(port).post("/api/auth/login",
                "{\"email\":\"someone@example.com\",\"password\":\"pass_word1\"}");
        assertThat(res.statusCode()).isEqualTo(500);
        assertThat(res.body()).isEqualTo("{\"message\":\"サーバーでエラーが起きました\",\"errors\":[]}");
    }

    @MockitoSpyBean
    RefreshTokenMapper refreshTokens;

    @Test
    void refreshで新しいトークンの保存に失敗したら500で古いトークンは使用済みにならない() throws Exception {
        Browser b = new Browser(port);
        assertThat(b.post("/api/auth/signup",
                "{\"email\":\"refreshdown@example.com\",\"password\":\"pass_word1\",\"handle\":\"refreshdown\",\"displayName\":\"x\"}")
                .statusCode()).isEqualTo(201);
        String before = b.refreshToken;

        doThrow(new DataAccessResourceFailureException("down")).when(refreshTokens)
                .insert(anyLong(), anyString(), anyString(), any());
        HttpResponse<String> failed = b.refresh();
        assertThat(failed.statusCode()).isEqualTo(500);
        assertThat(b.refreshToken).isEqualTo(before);

        reset(refreshTokens);
        assertThat(b.refresh().statusCode()).isEqualTo(200);
    }
}
