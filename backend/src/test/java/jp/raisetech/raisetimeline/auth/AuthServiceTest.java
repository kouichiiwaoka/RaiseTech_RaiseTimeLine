package jp.raisetech.raisetimeline.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import ch.qos.logback.classic.Level;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.error.ErrorResponse;
import jp.raisetech.raisetimeline.logging.LogCapture;
import jp.raisetech.raisetimeline.user.User;
import jp.raisetech.raisetimeline.user.UserMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.extension.RegisterExtension;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.InternalAuthenticationServiceException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;

/** 登録とログインの照合のサービスの単体テスト（SpringとDBを使わない）。 */
@ExtendWith(MockitoExtension.class)
class AuthServiceTest {

    static final long USER = 11;
    static final User SAVED = new User(USER, "taro@example.com", "hashed", "taro", "太郎", "");
    static final SignupRequest SIGNUP = new SignupRequest("Taro@Example.COM", "pass_word1", "taro", "太郎", AuthServiceTest.CODE);
    static final String CODE = "TestInviteCode01";
    static final ErrorResponse.FieldError EMAIL = new ErrorResponse.FieldError("email", "このメールアドレスは使えません");
    static final ErrorResponse.FieldError HANDLE = new ErrorResponse.FieldError("handle", "このユーザーIDは使えません");

    @RegisterExtension
    final LogCapture logs = new LogCapture(AuthService.class);

    @Mock
    UserMapper users;
    @Mock
    PasswordEncoder passwordEncoder;
    @Mock
    AuthenticationManager authenticationManager;
    @Mock
    LoginAttemptService loginAttempts;
    AuthService service;

    @BeforeEach
    void createService() {
        service = new AuthService(users, passwordEncoder, authenticationManager,
                new InviteCode(new SignupProperties(CODE, true)), loginAttempts);
        lenient().when(loginAttempts.tryStart("taro@example.com")).thenReturn(true);
    }

    void assertConflict(List<ErrorResponse.FieldError> errors) {
        assertThatThrownBy(() -> service.signup(SIGNUP)).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(e.getStatus().value()).isEqualTo(409);
            assertThat(e.getErrors()).isEqualTo(errors);
        });
    }

    void assertLoginFailed(LoginRequest req) {
        assertThatThrownBy(() -> service.authenticate(req)).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(e.getStatus().value()).isEqualTo(401);
            assertThat(e.getErrors()).isEmpty();
        }).hasMessage("メールアドレスかパスワードが違います");
    }

    /** 記録が1件だけで、だれのログインかと入力した値を書いていない。 */
    void assertLoginFailedLogged() {
        assertThat(logs.events()).singleElement().satisfies(e -> {
            assertThat(e.getLevel()).isEqualTo(Level.INFO);
            assertThat(e.getFormattedMessage()).isEqualTo("ログインに失敗しました");
            assertThat(LogCapture.fields(e)).isEqualTo(Map.of("event", "login_failed"));
            assertThat(e.getThrowableProxy()).isNull();
        });
    }

    // --- 登録（A-1〜A-3） ---

    @Test
    void 登録はメールアドレスを小文字にしパスワードをハッシュにして保存する() {
        when(passwordEncoder.encode("pass_word1")).thenReturn("hashed");
        when(users.insert("taro@example.com", "hashed", "taro", "太郎")).thenReturn(USER);
        when(users.findById(USER)).thenReturn(SAVED);

        assertThat(service.signup(SIGNUP)).isSameAs(SAVED);
        verify(users).existsByEmail("taro@example.com");
        verify(users).existsByHandle("taro");
    }

    static Stream<Arguments> taken() {
        return Stream.of(
                Arguments.of(true, false, List.of(EMAIL)),
                Arguments.of(false, true, List.of(HANDLE)),
                Arguments.of(true, true, List.of(EMAIL, HANDLE)));
    }

    @ParameterizedTest
    @MethodSource("taken")
    void 登録済みなら重なった項目だけを409で返し保存しない(boolean email, boolean handle,
            List<ErrorResponse.FieldError> errors) {
        when(users.existsByEmail("taro@example.com")).thenReturn(email);
        when(users.existsByHandle("taro")).thenReturn(handle);

        assertConflict(errors);
        verify(users, never()).insert(any(), any(), any(), any());
    }

    static Stream<Arguments> duplicates() {
        String text = "ERROR: duplicate key value violates unique constraint ";
        return Stream.of(
                Arguments.of(text + "\"users_handle_key\"", HANDLE),
                Arguments.of(text + "\"users_email_key\"", EMAIL),
                Arguments.of(null, EMAIL));
    }

    // 確かめた後に、同じ値の登録が先に済んだ場合
    @ParameterizedTest
    @MethodSource("duplicates")
    void 保存で重なったら制約の名前から項目を決めて409にする(String causeMessage, ErrorResponse.FieldError error) {
        when(passwordEncoder.encode(anyString())).thenReturn("hashed");
        when(users.insert("taro@example.com", "hashed", "taro", "太郎"))
                .thenThrow(new DuplicateKeyException("重複", new RuntimeException(causeMessage)));

        assertConflict(List.of(error));
    }

    @Test
    void 招待コードが違えば登録済みかを調べずに400にする() {
        SignupRequest wrong = new SignupRequest("taro@example.com", "pass_word1", "taro", "太郎", "TestInviteCode02");

        assertThatThrownBy(() -> service.signup(wrong)).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(e.getStatus().value()).isEqualTo(400);
            assertThat(e.getErrors()).containsExactly(new ErrorResponse.FieldError("inviteCode", "招待コードが違います"));
        });
        verifyNoInteractions(users, passwordEncoder);
    }

    // --- ログイン（A-4・A-5） ---

    @Test
    void ログインはメールアドレスを小文字にして照合する() {
        Authentication ok = UsernamePasswordAuthenticationToken.authenticated("user", null, List.of());
        when(authenticationManager.authenticate(
                UsernamePasswordAuthenticationToken.unauthenticated("taro@example.com", "pass_word1"))).thenReturn(ok);

        assertThat(service.authenticate(new LoginRequest("Taro@Example.COM", "pass_word1"))).isSameAs(ok);
        assertThat(logs.events()).isEmpty();
        // 同時に届いた分も断れるよう、照合の前に数える
        InOrder order = inOrder(loginAttempts, authenticationManager);
        order.verify(loginAttempts).tryStart("taro@example.com");
        order.verify(authenticationManager).authenticate(any());
        order.verify(loginAttempts).reset("taro@example.com");
    }

    @Test
    void 失敗が続いたメールアドレスは照合せずに429にして記録する() {
        when(loginAttempts.tryStart("taro@example.com")).thenReturn(false);

        assertThatThrownBy(() -> service.authenticate(new LoginRequest("Taro@Example.COM", "pass_word1")))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.getStatus().value()).isEqualTo(429);
                    assertThat(e.getErrors()).isEmpty();
                }).hasMessage("ログインの失敗が続いたため、しばらくログインできません。15分ほどたってからもう一度お試しください");
        verifyNoInteractions(authenticationManager);
        verify(loginAttempts, never()).reset(any());
        assertThat(logs.events()).singleElement().satisfies(e -> {
            assertThat(e.getLevel()).isEqualTo(Level.INFO);
            assertThat(LogCapture.fields(e)).isEqualTo(Map.of("event", "login_blocked"));
            assertThat(e.getFormattedMessage()).doesNotContain("taro");
        });
    }

    @Test
    void 試行を数えられなければ照合しない() {
        DataAccessResourceFailureException down = new DataAccessResourceFailureException("down");
        when(loginAttempts.tryStart("taro@example.com")).thenThrow(down);

        assertThatThrownBy(() -> service.authenticate(new LoginRequest("taro@example.com", "pass_word1"))).isSameAs(down);
        verifyNoInteractions(authenticationManager);
    }

    @Test
    void 照合に失敗したら401にして記録しDBの障害は401にも記録にもしない() {
        LoginRequest req = new LoginRequest("taro@example.com", "pass_word1");
        InternalAuthenticationServiceException down = new InternalAuthenticationServiceException("DBの障害");
        when(authenticationManager.authenticate(any())).thenThrow(new BadCredentialsException("違う")).thenThrow(down);

        assertLoginFailed(req);
        assertThatThrownBy(() -> service.authenticate(req)).isSameAs(down);
        assertLoginFailedLogged();
        verify(loginAttempts, never()).reset(any());
    }

    static Stream<String> passwordsOf72Bytes() {
        return Stream.of("a".repeat(72), "あ".repeat(24));
    }

    @ParameterizedTest
    @MethodSource("passwordsOf72Bytes")
    void 七十二バイトのパスワードは照合する(String password) {
        service.authenticate(new LoginRequest("taro@example.com", password));
        verify(authenticationManager).authenticate(
                UsernamePasswordAuthenticationToken.unauthenticated("taro@example.com", password));
    }

    static Stream<String> passwordsOver72Bytes() {
        return Stream.of("a".repeat(73), "あ".repeat(25));
    }

    @ParameterizedTest
    @MethodSource("passwordsOver72Bytes")
    void 七十二バイトを超えるパスワードは照合せずに401(String password) {
        assertLoginFailed(new LoginRequest("taro@example.com", password));
        verifyNoInteractions(authenticationManager);
        verify(loginAttempts).tryStart("taro@example.com");
        verify(loginAttempts, never()).reset(any());
        assertLoginFailedLogged();
    }

    @Test
    void idからユーザーを返しいなければnull() {
        when(users.findById(USER)).thenReturn(SAVED);
        when(users.findById(USER + 1)).thenReturn(null);

        assertThat(service.findUser(USER)).isSameAs(SAVED);
        assertThat(service.findUser(USER + 1)).isNull();
    }
}
