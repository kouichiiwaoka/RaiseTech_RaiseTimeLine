package jp.raisetech.raisetimeline.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.user.User;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 登録・ログイン・ログアウト・自分の情報（docs/technical-architecture.md「APIの一覧」）。 */
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService auth;
    private final SecurityContextRepository securityContextRepository;
    private final CookieCsrfTokenRepository csrfTokenRepository;

    public AuthController(AuthService auth, SecurityContextRepository securityContextRepository,
            CookieCsrfTokenRepository csrfTokenRepository) {
        this.auth = auth;
        this.securityContextRepository = securityContextRepository;
        this.csrfTokenRepository = csrfTokenRepository;
    }

    /** CSRFトークンをCookie（XSRF-TOKEN）で返す。トークンは読んだときに作られるため、ここで読む。 */
    @GetMapping("/csrf")
    public ResponseEntity<Void> csrf(CsrfToken token) {
        token.getToken();
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/signup")
    public ResponseEntity<MeResponse> signup(@Valid @RequestBody SignupRequest body,
            HttpServletRequest request, HttpServletResponse response) {
        User user = auth.signup(body);
        LoginUser principal = new LoginUser(user.id(), user.handle(), null);
        startSession(UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.getAuthorities()),
                request, response);
        return ResponseEntity.status(HttpStatus.CREATED).body(MeResponse.of(user));
    }

    @PostMapping("/login")
    public MeResponse login(@Valid @RequestBody LoginRequest body, HttpServletRequest request, HttpServletResponse response) {
        Authentication authentication = auth.authenticate(body);
        startSession(authentication, request, response);
        return MeResponse.of(currentUser((LoginUser) authentication.getPrincipal()));
    }

    /** その端末のログインの状態だけをサーバー側で消す。ほかの端末のセッションは残る。 */
    @PostMapping("/logout")
    public ResponseEntity<Void> logout(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session != null) {
            session.invalidate();
        }
        SecurityContextHolder.clearContext();
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/me")
    public MeResponse me(@AuthenticationPrincipal LoginUser principal) {
        return MeResponse.of(currentUser(principal));
    }

    private User currentUser(LoginUser principal) {
        User user = auth.findUser(principal.getId());
        if (user == null) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, SecurityConfig.UNAUTHORIZED_MESSAGE);
        }
        return user;
    }

    /**
     * ログインの状態を保存する。セッション固定攻撃を防ぐため、セッションIDとCSRFトークンを作り直す。
     * 自前のControllerで認証しているため、Spring Securityはこれらを自動では行わない。
     */
    private void startSession(Authentication authentication, HttpServletRequest request, HttpServletResponse response) {
        if (request.getSession(false) != null) {
            request.changeSessionId();
        }
        csrfTokenRepository.saveToken(csrfTokenRepository.generateToken(request), request, response);
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(authentication);
        SecurityContextHolder.setContext(context);
        securityContextRepository.saveContext(context, request, response);
    }
}
