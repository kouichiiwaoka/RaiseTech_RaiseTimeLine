package jp.raisetech.raisetimeline.auth;

import com.nimbusds.jose.jwk.source.ImmutableSecret;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Set;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import jp.raisetech.raisetimeline.error.ErrorResponse;
import jp.raisetech.raisetimeline.logging.RequestLogFilter;
import jp.raisetech.raisetimeline.user.User;
import jp.raisetech.raisetimeline.user.UserMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.ProviderManager;
import org.springframework.security.authentication.dao.DaoAuthenticationProvider;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtTimestampValidator;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.security.oauth2.server.resource.web.BearerTokenResolver;
import org.springframework.security.oauth2.server.resource.web.DefaultBearerTokenResolver;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter;
import tools.jackson.databind.json.JsonMapper;

/**
 * ログインの方式（docs/design/technical-architecture.md「ログインの方式」）。
 * APIはAuthorizationヘッダーのアクセストークン（JWT）で認証し、Cookieもセッションも使わない。
 * Cookieで認証しないため、CSRFトークンは使わない。リフレッシュトークンのCookieはSameSite=Strictと、Pathをrefreshに絞って守る。
 */
@Configuration
@EnableConfigurationProperties({JwtProperties.class, SignupProperties.class})
public class SecurityConfig {

    private static final Logger log = LoggerFactory.getLogger(SecurityConfig.class);

    static final String UNAUTHORIZED_MESSAGE = "ログインしてください";
    static final String FORBIDDEN_MESSAGE = "この操作はできません";

    /** ログインしていなくても使えるパス。API仕様書（OpenApiConfig）でも、これらには鍵を付けない。 */
    public static final List<String> PUBLIC_PATHS = List.of(
        "/api/auth/signup", "/api/auth/login", "/api/auth/refresh", "/api/auth/logout", "/api/health", "/error");

    /** アクセストークンを読まないパス。期限切れのトークンが付いていても、ログインや作り直し、ログアウトを止めないため。 */
    private static final Set<String> NO_BEARER_PATHS = Set.of(
            "/api/auth/signup", "/api/auth/login", "/api/auth/refresh", "/api/auth/logout");

    /** APIはJSONと画像だけを返すため、画面の部品（スクリプトなど）の読み込みとフレームへの埋め込みをすべて禁じる。 */
    static final String CONTENT_SECURITY_POLICY = "default-src 'none'; frame-ancestors 'none'";

    /** API仕様書とSwagger UIのパス（springdocの既定）。 */
    static final String[] API_DOCS_PATHS = {"/v3/api-docs", "/v3/api-docs/**", "/v3/api-docs.yaml", "/swagger-ui.html", "/swagger-ui/**"};

    /** Swagger UIは自分のオリジンのスクリプトと、インラインの書式・data:の画像を使うため、APIより緩める。埋め込みは禁じたまま。 */
    static final String API_DOCS_CONTENT_SECURITY_POLICY =
            "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'";

    /**
     * API仕様書とSwagger UI。ログインしていなくても開け、アクセストークンは読まない（不正なトークンが付いていても止めない）。
     * 下のapiSecurityより先に判定する。
     */
    @Bean
    @Order(1)
    SecurityFilterChain apiDocsSecurity(HttpSecurity http) throws Exception {
        http
                .securityMatcher(API_DOCS_PATHS)
                .authorizeHttpRequests(a -> a.anyRequest().permitAll())
                .csrf(c -> c.disable())
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .headers(h -> h
                        .contentSecurityPolicy(c -> c.policyDirectives(API_DOCS_CONTENT_SECURITY_POLICY))
                        .referrerPolicy(r -> r.policy(ReferrerPolicyHeaderWriter.ReferrerPolicy.NO_REFERRER)))
                .logout(l -> l.disable())
                .formLogin(f -> f.disable())
                .httpBasic(b -> b.disable())
                .requestCache(r -> r.disable());
        return http.build();
    }

    @Bean
    @Order(2)
    SecurityFilterChain apiSecurity(HttpSecurity http, JwtDecoder jwtDecoder, JsonMapper json) throws Exception {
        http
                .authorizeHttpRequests(a -> a
                        .requestMatchers(PUBLIC_PATHS.toArray(String[]::new)).permitAll()
                        .anyRequest().authenticated())
                .csrf(c -> c.disable())
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .oauth2ResourceServer(o -> o
                        .bearerTokenResolver(bearerTokenResolver())
                        .jwt(j -> j.decoder(jwtDecoder))
                        .authenticationEntryPoint((req, res, ex) -> write(res, json, HttpStatus.UNAUTHORIZED, UNAUTHORIZED_MESSAGE)))
                .addFilterAfter(SecurityConfig::putUserIdToLog, BearerTokenAuthenticationFilter.class)
                // X-Content-Type-Options・X-Frame-Options・Cache-Controlなどは既定で付く。XSS対策としてCSPなどを足す
                .headers(h -> h
                        .contentSecurityPolicy(c -> c.policyDirectives(CONTENT_SECURITY_POLICY))
                        .referrerPolicy(r -> r.policy(ReferrerPolicyHeaderWriter.ReferrerPolicy.NO_REFERRER)))
                .logout(l -> l.disable())
                .formLogin(f -> f.disable())
                .httpBasic(b -> b.disable())
                .requestCache(r -> r.disable())
                .exceptionHandling(e -> e
                        .authenticationEntryPoint((req, res, ex) -> write(res, json, HttpStatus.UNAUTHORIZED, UNAUTHORIZED_MESSAGE))
                        .accessDeniedHandler((req, res, ex) -> write(res, json, HttpStatus.FORBIDDEN, FORBIDDEN_MESSAGE)));
        return http.build();
    }

    private static BearerTokenResolver bearerTokenResolver() {
        DefaultBearerTokenResolver delegate = new DefaultBearerTokenResolver();
        return request -> NO_BEARER_PATHS.contains(request.getRequestURI()) ? null : delegate.resolve(request);
    }

    /** ログイン中なら、この後に出るログにユーザーの番号を付ける。消すのはRequestLogFilterが行う。 */
    private static void putUserIdToLog(ServletRequest req, ServletResponse res, FilterChain chain)
            throws IOException, ServletException {
        if (SecurityContextHolder.getContext().getAuthentication() instanceof JwtAuthenticationToken token) {
            MDC.put(RequestLogFilter.USER_ID, token.getToken().getSubject());
        }
        chain.doFilter(req, res);
    }

    private static void write(HttpServletResponse res, JsonMapper json, HttpStatus status, String message) throws IOException {
        res.setStatus(status.value());
        res.setContentType(MediaType.APPLICATION_JSON_VALUE);
        res.setCharacterEncoding("UTF-8");
        json.writeValue(res.getOutputStream(), ErrorResponse.of(message));
    }

    @Bean
    Clock clock() {
        return Clock.systemUTC();
    }

    @Bean
    SecretKey jwtSecretKey(JwtProperties properties) {
        String secret = properties.secret();
        byte[] bytes;
        if (secret == null || secret.isBlank()) {
            if (properties.requireSecret()) {
                throw new IllegalStateException("app.jwt.secret（環境変数APP_JWT_SECRET）を設定してください");
            }
            log.warn("app.jwt.secretが未設定のため、起動ごとに乱数の鍵を作ります。再起動するとアクセストークンは使えなくなります");
            bytes = new byte[32];
            new SecureRandom().nextBytes(bytes);
        } else {
            try {
                bytes = Base64.getDecoder().decode(secret.trim());
            } catch (IllegalArgumentException e) {
                throw new IllegalStateException("app.jwt.secretはbase64で書いてください");
            }
            if (bytes.length < 32) {
                throw new IllegalStateException("app.jwt.secretはbase64で32バイト以上にしてください");
            }
        }
        return new SecretKeySpec(bytes, "HmacSHA256");
    }

    @Bean
    JwtEncoder jwtEncoder(SecretKey key) {
        return new NimbusJwtEncoder(new ImmutableSecret<>(key));
    }

    /** 要求ごとの検証に使う。HS256だけを受け付け、期限は猶予なしで判定する。 */
    @Bean
    JwtDecoder jwtDecoder(SecretKey key, Clock clock) {
        JwtTimestampValidator timestamp = new JwtTimestampValidator(Duration.ZERO);
        timestamp.setClock(clock);
        return decoder(key, new DelegatingOAuth2TokenValidator<>(timestamp, requiredClaims()));
    }

    /** ログアウトだけで使う、期限を見ない読み取り。JwtDecoderの型のBeanを1つにするため包む。 */
    public record ExpiryIgnoringDecoder(JwtDecoder decoder) {}

    @Bean
    ExpiryIgnoringDecoder expiryIgnoringDecoder(SecretKey key) {
        return new ExpiryIgnoringDecoder(decoder(key, requiredClaims()));
    }

    private static JwtDecoder decoder(SecretKey key, OAuth2TokenValidator<Jwt> validator) {
        NimbusJwtDecoder decoder = NimbusJwtDecoder.withSecretKey(key).macAlgorithm(MacAlgorithm.HS256).build();
        decoder.setJwtValidator(validator);
        return decoder;
    }

    /** subが数値のユーザーid、sidがUUID、expがあること。 */
    private static OAuth2TokenValidator<Jwt> requiredClaims() {
        OAuth2Error invalid = new OAuth2Error("invalid_token", "required claims are missing", null);
        return jwt -> {
            try {
                Long.parseLong(jwt.getSubject());
                java.util.UUID.fromString(jwt.getClaimAsString(JwtService.SID));
            } catch (RuntimeException e) {
                return OAuth2TokenValidatorResult.failure(invalid);
            }
            return jwt.getExpiresAt() == null ? OAuth2TokenValidatorResult.failure(invalid) : OAuth2TokenValidatorResult.success();
        };
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        // DB設計書のとおりBCryptのハッシュをそのまま保存する（{bcrypt}の接頭辞を付けない）
        return new BCryptPasswordEncoder();
    }

    @Bean
    UserDetailsService userDetailsService(UserMapper users) {
        return email -> {
            User user = users.findByEmail(email);
            if (user == null) {
                throw new UsernameNotFoundException("not found");
            }
            return new LoginUser(user.id(), user.handle(), user.passwordHash());
        };
    }

    /** メールアドレスが無い場合も、DaoAuthenticationProviderが同じだけ時間をかけて照合する。 */
    @Bean
    AuthenticationManager authenticationManager(UserDetailsService userDetailsService, PasswordEncoder passwordEncoder) {
        DaoAuthenticationProvider provider = new DaoAuthenticationProvider(userDetailsService);
        provider.setPasswordEncoder(passwordEncoder);
        return new ProviderManager(provider);
    }
}
