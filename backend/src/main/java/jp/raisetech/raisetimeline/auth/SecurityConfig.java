package jp.raisetech.raisetimeline.auth;

import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import jp.raisetech.raisetimeline.error.ErrorResponse;
import jp.raisetech.raisetimeline.user.User;
import jp.raisetech.raisetimeline.user.UserMapper;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.ProviderManager;
import org.springframework.security.authentication.dao.DaoAuthenticationProvider;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import tools.jackson.databind.json.JsonMapper;

/**
 * ログインの方式（docs/technical-architecture.md「ログインの方式」）。
 * セッションはSpring Session JDBCでDBに保存する。CSRFトークンはCookie（XSRF-TOKEN）で渡し、画面はヘッダー（X-XSRF-TOKEN）で返す。
 */
@Configuration
public class SecurityConfig {

    static final String UNAUTHORIZED_MESSAGE = "ログインしてください";
    static final String FORBIDDEN_MESSAGE = "この操作はできません";

    @Bean
    SecurityFilterChain apiSecurity(HttpSecurity http, CookieCsrfTokenRepository csrfTokenRepository,
            SecurityContextRepository securityContextRepository, JsonMapper json) throws Exception {
        http
                .authorizeHttpRequests(a -> a
                        .requestMatchers("/api/auth/csrf", "/api/auth/signup", "/api/auth/login", "/api/health", "/error")
                        .permitAll()
                        .anyRequest().authenticated())
                .csrf(c -> c.spa().csrfTokenRepository(csrfTokenRepository))
                .securityContext(s -> s.securityContextRepository(securityContextRepository))
                // ログアウトはAuthControllerで行う（ログインしていなければ401にするため）
                .logout(l -> l.disable())
                .formLogin(f -> f.disable())
                .httpBasic(b -> b.disable())
                .requestCache(r -> r.disable())
                .exceptionHandling(e -> e
                        .authenticationEntryPoint((req, res, ex) -> write(res, json, HttpStatus.UNAUTHORIZED, UNAUTHORIZED_MESSAGE))
                        .accessDeniedHandler((req, res, ex) -> write(res, json, HttpStatus.FORBIDDEN, FORBIDDEN_MESSAGE)));
        return http.build();
    }

    private static void write(HttpServletResponse res, JsonMapper json, HttpStatus status, String message) throws IOException {
        res.setStatus(status.value());
        res.setContentType(MediaType.APPLICATION_JSON_VALUE);
        res.setCharacterEncoding("UTF-8");
        json.writeValue(res.getOutputStream(), ErrorResponse.of(message));
    }

    @Bean
    CookieCsrfTokenRepository csrfTokenRepository() {
        // 画面のJavaScriptがCookieから読めるよう、HttpOnlyを付けない
        CookieCsrfTokenRepository repository = CookieCsrfTokenRepository.withHttpOnlyFalse();
        repository.setCookieCustomizer(c -> c.sameSite("Lax"));
        return repository;
    }

    @Bean
    SecurityContextRepository securityContextRepository() {
        return new HttpSessionSecurityContextRepository();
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
