package jp.raisetech.raisetimeline.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import jakarta.servlet.http.Cookie;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Stream;
import jp.raisetech.raisetimeline.ControllerTest;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.user.User;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.ResultMatcher;
import tools.jackson.databind.json.JsonMapper;

/**
 * 登録・ログイン・refresh・ログアウト・自分の情報のコントローラーの単体テスト（DBを使わず、サービスはモック）。
 * コメントのC-1からC-11は、このクラスの中だけのテストの番号で、受入条件のID（A-01など）とは別のもの。
 */
@ControllerTest(AuthController.class)
class AuthControllerUnitTest {

    static final long USER = 11;
    static final UUID FAMILY = UUID.fromString("11111111-2222-3333-4444-555555555555");
    static final User HANAKO = new User(USER, "hanako@example.com", "hash", "hanako", "花子", "自己紹介");
    static final RefreshTokenService.Issued ISSUED = new RefreshTokenService.Issued("new-refresh", USER, FAMILY);
    static final String PASSWORD = "pass_word1";
    static final String SESSION = "{\"accessToken\":\"new-access\",\"tokenType\":\"Bearer\",\"expiresIn\":123,"
            + "\"user\":{\"id\":11,\"email\":\"hanako@example.com\",\"handle\":\"hanako\",\"displayName\":\"花子\"}}";
    static final String UNAUTHORIZED = "{\"message\":\"ログインしてください\",\"errors\":[]}";

    @Autowired
    MockMvc mvc;
    @Autowired
    JsonMapper json;
    @MockitoBean
    AuthService auth;
    @MockitoBean
    JwtService jwtService;
    @MockitoBean
    RefreshTokenService refreshTokens;

    /** 正しいリクエストの1項目だけを変える。nullなら項目ごと除く。 */
    static Map<String, Object> with(Map<String, Object> valid, String field, String value) {
        Map<String, Object> body = new HashMap<>(valid);
        if (value == null) {
            body.remove(field);
        } else {
            body.put(field, value);
        }
        return body;
    }

    static final Map<String, Object> SIGNUP = Map.of(
            "email", "hanako@example.com", "password", PASSWORD, "handle", "hanako", "displayName", "花子");
    static final Map<String, Object> LOGIN = Map.of("email", "hanako@example.com", "password", PASSWORD);

    /** 形式は正しく、長さだけが254文字か255文字のメールアドレス。 */
    static String email(int length) {
        String head = "a".repeat(64) + "@" + "b".repeat(63) + "." + "c".repeat(63) + ".";
        return head + "d".repeat(length - head.length() - 4) + ".com";
    }

    ResultActions send(String path, Object body) throws Exception {
        return mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)));
    }

    void issueTokens() {
        when(refreshTokens.start(USER)).thenReturn(ISSUED);
        when(jwtService.issue(USER, FAMILY)).thenReturn("new-access");
        when(jwtService.expiresInSeconds()).thenReturn(123L);
    }

    static ResultMatcher refreshCookie(String value, int maxAge) {
        return result -> {
            cookie().value("refresh_token", value).match(result);
            cookie().maxAge("refresh_token", maxAge).match(result);
            cookie().path("refresh_token", "/api/auth/refresh").match(result);
            cookie().httpOnly("refresh_token", true).match(result);
            cookie().sameSite("refresh_token", "Strict").match(result);
            cookie().secure("refresh_token", false).match(result);
        };
    }

    static final int SEVEN_DAYS = 604_800;

    // C-1
    @Test
    void 登録すると201でトークンと自分の情報とCookieを返し表示名は空白を除いて渡す() throws Exception {
        when(auth.signup(new SignupRequest("hanako@example.com", PASSWORD, "hanako", "花子", "my-code"))).thenReturn(HANAKO);
        issueTokens();

        send("/api/auth/signup", with(with(SIGNUP, "inviteCode", "my-code"), "displayName", " 　花子\n"))
                .andExpect(status().isCreated())
                .andExpect(content().string(SESSION))
                .andExpect(refreshCookie("new-refresh", SEVEN_DAYS));
    }

    static Stream<Arguments> 登録できる境界の値() {
        return Stream.of(
                Arguments.of("email", email(254)),
                Arguments.of("password", "!~aZ09#$"),
                Arguments.of("password", "a".repeat(72)),
                Arguments.of("handle", "a_1"),
                Arguments.of("handle", "a".repeat(15)),
                Arguments.of("displayName", "花"),
                Arguments.of("displayName", "😀".repeat(30)));
    }

    // C-2
    @ParameterizedTest
    @MethodSource("登録できる境界の値")
    void 登録の入力は上限と下限ちょうどまで受け付ける(String field, String value) throws Exception {
        when(auth.signup(any())).thenReturn(HANAKO);
        issueTokens();

        send("/api/auth/signup", with(SIGNUP, field, value)).andExpect(status().isCreated());

        verify(auth).signup(json.convertValue(with(SIGNUP, field, value), SignupRequest.class));
    }

    static Stream<Arguments> 登録できない値() {
        String emailForm = "メールアドレスの形式で入力してください";
        String password = "パスワードは半角の英字・数字・記号で8文字以上72文字までです";
        String handle = "ユーザーIDは半角の英小文字・数字・_で3文字以上15文字までです";
        String tooLongName = "表示名は30文字までです";
        String badName = "表示名に改行や使えない文字は使えません";
        return Stream.of(
                Arguments.of("email", "", "メールアドレスを入力してください"),
                Arguments.of("email", email(255), "メールアドレスは254文字までです"),
                Arguments.of("email", "not-an-email", emailForm),
                Arguments.of("email", "あhanako@example.com", emailForm),
                Arguments.of("password", null, "パスワードを入力してください"),
                Arguments.of("password", "a".repeat(7), password),
                Arguments.of("password", "a".repeat(73), password),
                Arguments.of("password", "pass word1", password),
                Arguments.of("password", "パスワード1234", password),
                Arguments.of("handle", null, "ユーザーIDを入力してください"),
                Arguments.of("handle", "ab", handle),
                Arguments.of("handle", "a".repeat(16), handle),
                Arguments.of("handle", "Hanako", handle),
                Arguments.of("handle", "hana-ko", handle),
                Arguments.of("displayName", " 　\n", "表示名を入力してください"),
                Arguments.of("displayName", "あ".repeat(31), tooLongName),
                Arguments.of("displayName", "😀".repeat(31), tooLongName),
                Arguments.of("displayName", "一行目\n二行目", badName),
                Arguments.of("displayName", "a\u0000b", badName),
                Arguments.of("displayName", "花子\u0000", badName));
    }

    void assertRejected(ResultActions result, String field, String message) throws Exception {
        result.andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("入力内容を確かめてください"))
                .andExpect(content().string(containsString("{\"field\":\"" + field + "\",\"message\":\"" + message + "\"}")));
        verifyNoInteractions(auth, refreshTokens, jwtService);
    }

    // C-3
    @ParameterizedTest
    @MethodSource("登録できない値")
    void 登録の入力がルールに合わなければ400で項目と理由を返しサービスを呼ばない(String field, String value, String message)
            throws Exception {
        assertRejected(send("/api/auth/signup", with(SIGNUP, field, value)), field, message);
    }

    // C-3
    @Test
    void 登録の項目がすべて無ければ4項目の理由を返す() throws Exception {
        send("/api/auth/signup", Map.of())
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors.length()").value(4));
        verifyNoInteractions(auth);
    }

    // C-4
    @Test
    void 登録済みなら409と項目を返しトークンもCookieも作らない() throws Exception {
        when(auth.signup(any())).thenThrow(
                new ApiException(HttpStatus.CONFLICT, "登録済みの項目があります", List.of(AuthService.EMAIL_TAKEN)));

        send("/api/auth/signup", SIGNUP)
                .andExpect(status().isConflict())
                .andExpect(content().string("{\"message\":\"登録済みの項目があります\",\"errors\":["
                        + "{\"field\":\"email\",\"message\":\"このメールアドレスは使えません\"}]}"))
                .andExpect(cookie().doesNotExist("refresh_token"));
        verifyNoInteractions(refreshTokens, jwtService);
    }

    void authenticated() {
        when(auth.authenticate(new LoginRequest("hanako@example.com", PASSWORD))).thenReturn(
                UsernamePasswordAuthenticationToken.authenticated(new LoginUser(USER, "hanako", null), null, List.of()));
    }

    // C-5
    @Test
    void ログインすると200で照合した人のトークンとCookieを返す() throws Exception {
        authenticated();
        when(auth.findUser(USER)).thenReturn(HANAKO);
        issueTokens();

        send("/api/auth/login", LOGIN)
                .andExpect(status().isOk())
                .andExpect(content().string(SESSION))
                .andExpect(refreshCookie("new-refresh", SEVEN_DAYS));
    }

    // C-5
    @Test
    void 照合の後に人が消えていたらログインは401でトークンを作らない() throws Exception {
        authenticated();

        send("/api/auth/login", LOGIN).andExpect(status().isUnauthorized()).andExpect(content().string(UNAUTHORIZED));
        verify(auth).findUser(USER);
        verifyNoInteractions(refreshTokens, jwtService);
    }

    static Stream<Arguments> ログインできない値() {
        return Stream.of(
                Arguments.of("email", null, "メールアドレスを入力してください"),
                Arguments.of("email", "", "メールアドレスを入力してください"),
                Arguments.of("email", " ", "メールアドレスを入力してください"),
                Arguments.of("email", email(255), "メールアドレスは254文字までです"),
                Arguments.of("email", "hana\u0000ko@example.com", "メールアドレスの形式で入力してください"),
                Arguments.of("password", null, "パスワードを入力してください"),
                Arguments.of("password", "", "パスワードを入力してください"));
    }

    // C-6
    @ParameterizedTest
    @MethodSource("ログインできない値")
    void ログインの入力が空か長すぎるかNULを含むメールアドレスなら400でサービスを呼ばない(String field, String value, String message)
            throws Exception {
        assertRejected(send("/api/auth/login", with(LOGIN, field, value)), field, message);
    }

    // C-6（長さや形の違いは400にせず、サービスの照合に任せる）
    @Test
    void ログインは254文字のメールアドレスと73文字のパスワードをサービスに渡す() throws Exception {
        LoginRequest request = new LoginRequest(email(254), "a".repeat(73));
        when(auth.authenticate(request)).thenThrow(new ApiException(HttpStatus.UNAUTHORIZED, AuthService.LOGIN_FAILED_MESSAGE));

        send("/api/auth/login", request)
                .andExpect(status().isUnauthorized())
                .andExpect(content().string("{\"message\":\"メールアドレスかパスワードが違います\",\"errors\":[]}"))
                .andExpect(cookie().doesNotExist("refresh_token"));
    }

    // C-6
    @ParameterizedTest
    @ValueSource(strings = {"/api/auth/signup", "/api/auth/login"})
    void 登録とログインのJSONが壊れていれば400(String path) throws Exception {
        mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content("{\"email\":"))
                .andExpect(status().isBadRequest())
                .andExpect(content().string("{\"message\":\"リクエストの形が正しくありません\",\"errors\":[]}"));
        verifyNoInteractions(auth);
    }

    // C-7
    @Test
    void refreshすると作り直したトークンとCookieを返す() throws Exception {
        when(refreshTokens.rotate("old-refresh")).thenReturn(ISSUED);
        when(auth.findUser(USER)).thenReturn(HANAKO);
        issueTokens();

        mvc.perform(post("/api/auth/refresh").cookie(new Cookie("refresh_token", "old-refresh")))
                .andExpect(status().isOk())
                .andExpect(content().string(SESSION))
                .andExpect(refreshCookie("new-refresh", SEVEN_DAYS));
        verify(refreshTokens, never()).start(USER);
    }

    // C-7
    @Test
    void refreshのCookieが無ければ401でCookieを消す() throws Exception {
        mvc.perform(post("/api/auth/refresh"))
                .andExpect(status().isUnauthorized())
                .andExpect(content().string(UNAUTHORIZED))
                .andExpect(refreshCookie("", 0));
        verify(refreshTokens).rotate(null);
        verifyNoInteractions(auth, jwtService);
    }

    // C-7
    @Test
    void refreshのトークンが使えなければ401でCookieを消す() throws Exception {
        when(refreshTokens.rotate("unknown")).thenReturn(null);

        mvc.perform(post("/api/auth/refresh").cookie(new Cookie("refresh_token", "unknown")))
                .andExpect(status().isUnauthorized())
                .andExpect(content().string(UNAUTHORIZED))
                .andExpect(refreshCookie("", 0));
        verify(refreshTokens).rotate("unknown");
        verifyNoInteractions(auth, jwtService);
    }

    // C-7
    @Test
    void refreshの人が消えていたら401でCookieを消す() throws Exception {
        when(refreshTokens.rotate("old-refresh")).thenReturn(ISSUED);

        mvc.perform(post("/api/auth/refresh").cookie(new Cookie("refresh_token", "old-refresh")))
                .andExpect(status().isUnauthorized())
                .andExpect(content().string(UNAUTHORIZED))
                .andExpect(refreshCookie("", 0));
        verify(auth).findUser(USER);
        verifyNoInteractions(jwtService);
    }

    // C-8
    @Test
    void ログアウトすると204でその系列を失効させCookieを消す() throws Exception {
        when(jwtService.familyIdIgnoringExpiry("my-access")).thenReturn(FAMILY);

        mvc.perform(post("/api/auth/logout").header(HttpHeaders.AUTHORIZATION, "Bearer my-access"))
                .andExpect(status().isNoContent())
                .andExpect(content().string(""))
                .andExpect(refreshCookie("", 0));
        verify(refreshTokens).revoke(FAMILY);
    }

    // C-8（何を読んでも系列が返る状態にして、Bearerでなければ読まないことを確かめる）
    @ParameterizedTest
    @ValueSource(strings = {"", "Basic dXNlcjpwYXNz", "Bearer"})
    void Bearerでないヘッダーのログアウトはトークンとして読まず401(String authorization) throws Exception {
        when(jwtService.familyIdIgnoringExpiry(anyString())).thenReturn(FAMILY);

        mvc.perform(post("/api/auth/logout").header(HttpHeaders.AUTHORIZATION, authorization))
                .andExpect(status().isUnauthorized())
                .andExpect(content().string(UNAUTHORIZED));
        verifyNoInteractions(jwtService, refreshTokens);
    }

    // C-8
    @Test
    void ヘッダーが無いか読めないトークンのログアウトは401で失効させない() throws Exception {
        mvc.perform(post("/api/auth/logout")).andExpect(status().isUnauthorized());
        verifyNoInteractions(jwtService);

        mvc.perform(post("/api/auth/logout").header(HttpHeaders.AUTHORIZATION, "Bearer broken"))
                .andExpect(status().isUnauthorized())
                .andExpect(content().string(UNAUTHORIZED));
        verify(jwtService).familyIdIgnoringExpiry("broken");
        verifyNoInteractions(refreshTokens);
    }

    // C-9
    @Test
    void 自分の情報を返し人が消えていたら401() throws Exception {
        when(auth.findUser(USER)).thenReturn(HANAKO, (User) null);

        mvc.perform(get("/api/auth/me").with(jwt().jwt(j -> j.subject("11"))))
                .andExpect(status().isOk())
                .andExpect(content().string(
                        "{\"id\":11,\"email\":\"hanako@example.com\",\"handle\":\"hanako\",\"displayName\":\"花子\"}"));
        mvc.perform(get("/api/auth/me").with(jwt().jwt(j -> j.subject("11"))))
                .andExpect(status().isUnauthorized())
                .andExpect(content().string(UNAUTHORIZED));
    }

    // C-11（今は権限の区別が無く、匿名の人は401になるため、匿名ではないが認証の済んでいない人で403を起こす）
    @Test
    void 権限が足りなければ共通の形の403() throws Exception {
        mvc.perform(get("/api/auth/me").with(authentication(new TestingAuthenticationToken("hanako", "x"))))
                .andExpect(status().isForbidden())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(content().string("{\"message\":\"この操作はできません\",\"errors\":[]}"));
        verifyNoInteractions(auth);
    }

    // C-10（本番の設定。作るときと消すときの両方に付ける）
    @Test
    void cookieSecureがtrueならどのCookieにもSecureを付ける() {
        AuthController controller = new AuthController(auth, jwtService, refreshTokens,
                new JwtProperties("", true, Duration.ofMinutes(5), Duration.ofDays(7), true));
        when(refreshTokens.rotate("old-refresh")).thenReturn(ISSUED);
        when(auth.findUser(USER)).thenReturn(HANAKO);
        when(jwtService.familyIdIgnoringExpiry("my-access")).thenReturn(FAMILY);

        assertThat(Stream.of(controller.refresh("old-refresh"), controller.refresh("unknown"), controller.logout("Bearer my-access"))
                .map(res -> res.getHeaders().getFirst(HttpHeaders.SET_COOKIE)))
                .hasSize(3).allSatisfy(c -> assertThat(c).contains("; Secure").contains("Path=/api/auth/refresh"));
    }
}
