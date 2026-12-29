package jp.raisetech.raisetimeline.auth;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.error.ErrorResponse;
import jp.raisetech.raisetimeline.user.User;
import jp.raisetech.raisetimeline.user.UserMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

/** 登録とログインの照合。ログインの状態の保存はAuthControllerが行う。 */
@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    static final String LOGIN_FAILED_MESSAGE = "メールアドレスかパスワードが違います";
    static final String LOGIN_BLOCKED_MESSAGE = "ログインの失敗が続いたため、しばらくログインできません。"
            + LoginAttemptService.LOCK.toMinutes() + "分ほどたってからもう一度お試しください";
    static final ErrorResponse.FieldError EMAIL_TAKEN = new ErrorResponse.FieldError("email", "このメールアドレスは使えません");
    static final ErrorResponse.FieldError HANDLE_TAKEN = new ErrorResponse.FieldError("handle", "このユーザーIDは使えません");

    /** BCryptが扱える長さ。超えた分は照合に使われないため、超えるパスワードは照合せずに失敗にする。 */
    private static final int BCRYPT_MAX_BYTES = 72;

    private final UserMapper users;
    private final PasswordEncoder passwordEncoder;
    private final AuthenticationManager authenticationManager;
    private final InviteCode inviteCode;
    private final LoginAttemptService loginAttempts;

    public AuthService(UserMapper users, PasswordEncoder passwordEncoder, AuthenticationManager authenticationManager,
            InviteCode inviteCode, LoginAttemptService loginAttempts) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.authenticationManager = authenticationManager;
        this.inviteCode = inviteCode;
        this.loginAttempts = loginAttempts;
    }

    /** 登録する。メールアドレスかユーザーIDが登録済みなら409で、重なった項目を返す。 */
    public User signup(SignupRequest req) {
        // 登録済みかどうかを、招待コードを知らない人に答えないため、先に確かめる
        inviteCode.check(req.inviteCode());
        String email = normalizeEmail(req.email());
        List<ErrorResponse.FieldError> taken = new ArrayList<>();
        if (users.existsByEmail(email)) {
            taken.add(EMAIL_TAKEN);
        }
        if (users.existsByHandle(req.handle())) {
            taken.add(HANDLE_TAKEN);
        }
        if (!taken.isEmpty()) {
            throw conflict(taken);
        }
        long id;
        try {
            id = users.insert(email, passwordEncoder.encode(req.password()), req.handle(), req.displayName());
        } catch (DuplicateKeyException e) {
            // 確かめた後に同じ値の登録が先に済んだ場合。どの一意制約に違反したかで項目を決める
            throw conflict(List.of(fieldOf(e)));
        }
        return users.findById(id);
    }

    /**
     * メールアドレスとパスワードを照合する。どちらが違っても同じ401を返す。
     * 失敗が続いたメールアドレスは、登録の有無によらず、照合せずに429を返す。
     * 401の例外で試行の回数が取り消されるため、@Transactionalを付けない（{@link LoginAttemptService}）。
     */
    public Authentication authenticate(LoginRequest req) {
        String email = normalizeEmail(req.email());
        if (!loginAttempts.tryStart(email)) {
            log.atInfo().addKeyValue("event", "login_blocked").log("失敗が続いているため、ログインを断りました");
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, LOGIN_BLOCKED_MESSAGE);
        }
        if (req.password().getBytes(StandardCharsets.UTF_8).length > BCRYPT_MAX_BYTES) {
            throw loginFailed();
        }
        try {
            Authentication authentication = authenticationManager.authenticate(
                    UsernamePasswordAuthenticationToken.unauthenticated(email, req.password()));
            loginAttempts.reset(email);
            return authentication;
        } catch (BadCredentialsException e) {
            // メールアドレスが無い場合も、DaoAuthenticationProviderはBadCredentialsExceptionにする。
            // DBの障害（InternalAuthenticationServiceException）などは401にせず、500としてログに残す
            throw loginFailed();
        }
    }

    public User findUser(long id) {
        return users.findById(id);
    }

    static String normalizeEmail(String email) {
        return email.toLowerCase(Locale.ROOT);
    }

    private static ApiException conflict(List<ErrorResponse.FieldError> errors) {
        return new ApiException(HttpStatus.CONFLICT, "登録済みの項目があります", errors);
    }

    /** 失敗を記録し、401の例外を作る。だれのログインかは、メールアドレスが個人情報のため書かない。 */
    private static ApiException loginFailed() {
        log.atInfo().addKeyValue("event", "login_failed").log("ログインに失敗しました");
        return new ApiException(HttpStatus.UNAUTHORIZED, LOGIN_FAILED_MESSAGE);
    }

    private static ErrorResponse.FieldError fieldOf(DuplicateKeyException e) {
        // PostgreSQLの文言は「unique constraint "users_handle_key"」の形で制約名を含む。ドライバーはruntimeOnlyのため型では見ない
        String message = e.getMostSpecificCause().getMessage();
        if (message != null && message.contains("\"users_handle_key\"")) {
            return HANDLE_TAKEN;
        }
        return EMAIL_TAKEN;
    }
}
