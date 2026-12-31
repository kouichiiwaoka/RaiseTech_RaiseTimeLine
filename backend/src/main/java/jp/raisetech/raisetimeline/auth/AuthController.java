package jp.raisetech.raisetimeline.auth;

import jakarta.validation.Valid;
import java.time.Duration;
import java.util.UUID;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.error.ErrorResponse;
import jp.raisetech.raisetimeline.user.User;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 登録・ログイン・トークンの作り直し・ログアウト・自分の情報（docs/design/technical-architecture.md「APIの一覧」）。 */
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    static final String REFRESH_COOKIE = "refresh_token";
    static final String REFRESH_PATH = "/api/auth/refresh";
    private static final String BEARER = "Bearer ";

    private final AuthService auth;
    private final JwtService jwt;
    private final RefreshTokenService refreshTokens;
    private final JwtProperties properties;

    public AuthController(AuthService auth, JwtService jwt, RefreshTokenService refreshTokens, JwtProperties properties) {
        this.auth = auth;
        this.jwt = jwt;
        this.refreshTokens = refreshTokens;
        this.properties = properties;
    }

    @PostMapping("/signup")
    public ResponseEntity<AuthResponse> signup(@Valid @RequestBody SignupRequest body) {
        User user = auth.signup(body);
        return respond(HttpStatus.CREATED, user, refreshTokens.start(user.id()));
    }

    @PostMapping("/login")
    public ResponseEntity<AuthResponse> login(@Valid @RequestBody LoginRequest body) {
        Authentication authentication = auth.authenticate(body);
        User user = currentUser(((LoginUser) authentication.getPrincipal()).getId());
        return respond(HttpStatus.OK, user, refreshTokens.start(user.id()));
    }

    /** リフレッシュトークンのCookieで、新しいアクセストークンとリフレッシュトークンを返す。使えなければCookieを消して401。 */
    @PostMapping("/refresh")
    public ResponseEntity<?> refresh(@CookieValue(name = REFRESH_COOKIE, required = false) String token) {
        RefreshTokenService.Issued issued = refreshTokens.rotate(token);
        User user = issued == null ? null : auth.findUser(issued.userId());
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .header(HttpHeaders.SET_COOKIE, clearCookie().toString())
                    .body(ErrorResponse.of(SecurityConfig.UNAUTHORIZED_MESSAGE));
        }
        return respond(HttpStatus.OK, user, issued);
    }

    /**
     * その端末のリフレッシュトークンの系列を失効させ、Cookieを消す。ほかの端末の系列は残る。
     * Cookieはrefreshのパスにしか届かないため、アクセストークンのsidで系列を決める。期限切れのアクセストークンでもよい。
     * 発行済みのアクセストークンは、期限（最長5分）まで使える。
     */
    @PostMapping("/logout")
    public ResponseEntity<Void> logout(@RequestHeader(name = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
        UUID familyId = authorization != null && authorization.startsWith(BEARER)
                ? jwt.familyIdIgnoringExpiry(authorization.substring(BEARER.length()))
                : null;
        if (familyId == null) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, SecurityConfig.UNAUTHORIZED_MESSAGE);
        }
        refreshTokens.revoke(familyId);
        return ResponseEntity.noContent().header(HttpHeaders.SET_COOKIE, clearCookie().toString()).build();
    }

    @GetMapping("/me")
    public MeResponse me(@AuthenticationPrincipal Jwt principal) {
        return MeResponse.of(currentUser(Long.parseLong(principal.getSubject())));
    }

    private User currentUser(long id) {
        User user = auth.findUser(id);
        if (user == null) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, SecurityConfig.UNAUTHORIZED_MESSAGE);
        }
        return user;
    }

    private ResponseEntity<AuthResponse> respond(HttpStatus status, User user, RefreshTokenService.Issued issued) {
        String accessToken = jwt.issue(user.id(), issued.familyId());
        return ResponseEntity.status(status)
                .header(HttpHeaders.SET_COOKIE, refreshCookie(issued.token(), properties.refreshTokenTtl()).toString())
                .body(AuthResponse.of(accessToken, jwt.expiresInSeconds(), MeResponse.of(user)));
    }

    /** 作るときと消すときで、名前・Path・属性をそろえる。そろえないとブラウザが消さない。 */
    private ResponseCookie refreshCookie(String value, Duration maxAge) {
        return ResponseCookie.from(REFRESH_COOKIE, value)
                .httpOnly(true)
                .secure(properties.cookieSecure())
                .sameSite("Strict")
                .path(REFRESH_PATH)
                .maxAge(maxAge)
                .build();
    }

    private ResponseCookie clearCookie() {
        return refreshCookie("", Duration.ZERO);
    }
}
