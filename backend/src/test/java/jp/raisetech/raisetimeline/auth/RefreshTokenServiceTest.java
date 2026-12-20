package jp.raisetech.raisetimeline.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

import ch.qos.logback.classic.Level;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import jp.raisetech.raisetimeline.auth.RefreshTokenService.Issued;
import jp.raisetech.raisetimeline.logging.LogCapture;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.mockito.InOrder;

/** リフレッシュトークンのサービスの単体テスト（SpringとDBを使わない）。 */
class RefreshTokenServiceTest {

    static final long USER = 11;
    static final long ROW = 5555;
    static final UUID FAMILY = UUID.fromString("0f8fad5b-d9cb-469f-a165-70867728950e");
    static final Duration REFRESH_TTL = Duration.ofDays(7);
    static final String TOKEN = "old-token";

    @RegisterExtension
    final LogCapture logs = new LogCapture(RefreshTokenService.class);

    final RefreshTokenMapper tokens = mock(RefreshTokenMapper.class);
    final TestClock clock = new TestClock();
    final Instant now = clock.instant();
    final RefreshTokenService service = new RefreshTokenService(tokens,
            new JwtProperties("", false, Duration.ofSeconds(90), REFRESH_TTL, false), clock);

    /** 実装のhashを使わずに計算する。同じ式で比べると、ハッシュの間違いに気付けないため。 */
    static String sha256(String token) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
        return String.format("%064x", new BigInteger(1, digest));
    }

    void stored(Instant expiresAt, Instant usedAt, Instant revokedAt) throws Exception {
        when(tokens.findByHashForUpdate(sha256(TOKEN)))
                .thenReturn(new RefreshTokenMapper.Row(ROW, USER, FAMILY.toString(), expiresAt, usedAt, revokedAt));
    }

    /** 使えないトークンとして断り、行を読む以外のことをしない。 */
    void assertRejectedWithoutWriting() throws Exception {
        assertThat(service.rotate(TOKEN)).isNull();
        verify(tokens).findByHashForUpdate(sha256(TOKEN));
        verifyNoMoreInteractions(tokens);
        assertThat(logs.events()).isEmpty();
    }

    @Test
    void 系列を始めるたびに違うトークンと系列を作りDBにはハッシュと期限を渡す() throws Exception {
        Issued first = service.start(USER);
        Issued second = service.start(USER);

        // 32バイトの乱数を、URLで使える文字だけのbase64にした長さ
        assertThat(first.token()).matches("[A-Za-z0-9_-]{43}").isNotEqualTo(second.token());
        assertThat(first.familyId()).isNotEqualTo(second.familyId());
        assertThat(first.userId()).isEqualTo(USER);
        verify(tokens).insert(USER, first.familyId().toString(), sha256(first.token()), now.plus(REFRESH_TTL));
        verify(tokens).insert(USER, second.familyId().toString(), sha256(second.token()), now.plus(REFRESH_TTL));
    }

    @ParameterizedTest
    @NullAndEmptySource
    void トークンが無いか空なら問い合わせずにnull(String token) {
        assertThat(service.rotate(token)).isNull();
        verifyNoInteractions(tokens);
    }

    @Test
    void 知らないトークンはnull() throws Exception {
        assertRejectedWithoutWriting();
    }

    @Test
    void 失効済みのトークンはnull() throws Exception {
        stored(now.plusSeconds(1), null, now.minusSeconds(1));
        assertRejectedWithoutWriting();
    }

    @Test
    void 期限ちょうどのトークンはnull() throws Exception {
        stored(now, null, null);
        assertRejectedWithoutWriting();
    }

    @Test
    void 使用済みでも失効済みなら系列の失効をやり直さない() throws Exception {
        stored(now.plusSeconds(1), now.minusSeconds(2), now.minusSeconds(1));
        assertRejectedWithoutWriting();
    }

    @Test
    void 使用済みでも期限切れなら系列を失効させない() throws Exception {
        stored(now, now.minusSeconds(2), null);
        assertRejectedWithoutWriting();
    }

    @Test
    void 期限の直前なら古いトークンを使用済みにしてから同じ系列で新しく発行する() throws Exception {
        stored(now.plusNanos(1), null, null);

        Issued issued = service.rotate(TOKEN);

        assertThat(issued.userId()).isEqualTo(USER);
        assertThat(issued.familyId()).isEqualTo(FAMILY);
        assertThat(issued.token()).isNotEqualTo(TOKEN);
        InOrder order = inOrder(tokens);
        order.verify(tokens).findByHashForUpdate(sha256(TOKEN));
        order.verify(tokens).markUsed(ROW, now);
        order.verify(tokens).insert(USER, FAMILY.toString(), sha256(issued.token()), now.plus(REFRESH_TTL));
        order.verifyNoMoreInteractions();
        assertThat(logs.events()).isEmpty();
    }

    @Test
    void 使用済みのトークンが再び来たら系列を失効させて記録しnull() throws Exception {
        stored(now.plusSeconds(1), now.minusSeconds(1), null);

        assertThat(service.rotate(TOKEN)).isNull();

        verify(tokens).findByHashForUpdate(sha256(TOKEN));
        verify(tokens).revokeFamily(FAMILY.toString(), now);
        verifyNoMoreInteractions(tokens);
        assertThat(logs.events()).singleElement().satisfies(e -> {
            assertThat(e.getLevel()).isEqualTo(Level.WARN);
            assertThat(e.getFormattedMessage()).isEqualTo("使用済みのリフレッシュトークンが再び使われました");
            assertThat(LogCapture.fields(e)).isEqualTo(Map.of("event", "refresh_token_reused", "user_id", "11"));
        });
    }

    // nullで返すとコミットされ、古いトークンが使用済みのまま残ってしまう
    @Test
    void 新しいトークンの保存に失敗したら例外のまま返す() throws Exception {
        stored(now.plusSeconds(1), null, null);
        RuntimeException failure = new IllegalStateException("保存の失敗");
        doThrow(failure).when(tokens).insert(anyLong(), anyString(), anyString(), any());

        assertThatThrownBy(() -> service.rotate(TOKEN)).isSameAs(failure);
    }

    @Test
    void 失効は系列をロックしてから行う() {
        service.revoke(FAMILY);

        InOrder order = inOrder(tokens);
        order.verify(tokens).lockFamily(FAMILY.toString());
        order.verify(tokens).revokeFamily(FAMILY.toString(), now);
        order.verifyNoMoreInteractions();
    }
}
