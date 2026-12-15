package jp.raisetech.raisetimeline.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.UUID;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;

/** アクセストークンのサービスの単体テスト（SpringとDBを使わない）。署名と読み取りは、SecurityConfigが作る本物を使う。 */
class JwtServiceTest {

    static final UUID FAMILY = UUID.fromString("0f8fad5b-d9cb-469f-a165-70867728950e");
    // リフレッシュトークンの期間と取り違えたら気付けるよう、違う値にする
    static final JwtProperties PROPERTIES =
            new JwtProperties("", false, Duration.ofSeconds(90), Duration.ofDays(7), false);

    final SecurityConfig config = new SecurityConfig();
    final TestClock clock = new TestClock();
    final JwtService service = serviceWith(key(1));

    /** テストのためだけの鍵。 */
    static SecretKey key(int fill) {
        byte[] bytes = new byte[32];
        Arrays.fill(bytes, (byte) fill);
        return new SecretKeySpec(bytes, "HmacSHA256");
    }

    JwtService serviceWith(SecretKey key) {
        return new JwtService(config.jwtEncoder(key), config.expiryIgnoringDecoder(key), PROPERTIES, clock);
    }

    @Test
    void 発行したトークンにユーザーと系列と発行日時と期限が入る() {
        Instant now = clock.instant();

        Jwt jwt = config.jwtDecoder(key(1), clock).decode(service.issue(11, FAMILY));

        assertThat(jwt.getSubject()).isEqualTo("11");
        assertThat(jwt.getClaimAsString("sid")).isEqualTo(FAMILY.toString());
        assertThat(jwt.getIssuedAt()).isEqualTo(now);
        assertThat(jwt.getExpiresAt()).isEqualTo(now.plusSeconds(90));
        assertThat(jwt.getHeaders()).containsEntry("alg", "HS256");
        // 個人情報など、ほかの項目を入れない
        assertThat(jwt.getClaims()).containsOnlyKeys("sub", "sid", "iat", "exp");
    }

    @Test
    void 有効期間を秒で返す() {
        assertThat(service.expiresInSeconds()).isEqualTo(90);
    }

    @Test
    void 系列のidは期限が切れたトークンからも読める() {
        // 実際の時刻で見ても期限が切れているよう、1日前に発行する
        clock.advance(Duration.ofDays(-1));
        String token = service.issue(11, FAMILY);
        assertThat(service.familyIdIgnoringExpiry(token)).isEqualTo(FAMILY);

        clock.advance(Duration.ofDays(1));
        assertThatThrownBy(() -> config.jwtDecoder(key(1), clock).decode(token)).isInstanceOf(JwtException.class);
        assertThat(service.familyIdIgnoringExpiry(token)).isEqualTo(FAMILY);
    }

    @Test
    void 別の鍵で署名したトークンはnull() {
        assertThat(service.familyIdIgnoringExpiry(serviceWith(key(2)).issue(11, FAMILY))).isNull();
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "abc", "a.b.c"})
    void 形が違うトークンはnull(String token) {
        assertThat(service.familyIdIgnoringExpiry(token)).isNull();
    }

    // 本物の読み取りはUUIDでないsidを先に断るため、読み取りを差し替えて確かめる
    @Test
    void 系列のidがUUIDでなければnull() {
        JwtDecoder decoder = mock(JwtDecoder.class);
        when(decoder.decode("token")).thenReturn(
                Jwt.withTokenValue("token").header("alg", "HS256").claim("sid", "not-uuid").build());
        JwtService replaced = new JwtService(config.jwtEncoder(key(1)),
                new SecurityConfig.ExpiryIgnoringDecoder(decoder), PROPERTIES, clock);

        assertThat(replaced.familyIdIgnoringExpiry("token")).isNull();
    }
}
