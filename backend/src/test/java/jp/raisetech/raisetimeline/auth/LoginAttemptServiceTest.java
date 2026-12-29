package jp.raisetech.raisetimeline.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

/** ログインの試行を数えるサービスの単体テスト（SpringとDBを使わない）。 */
class LoginAttemptServiceTest {

    static final Instant NOW = Instant.parse("2026-01-01T00:00:00Z");
    static final Instant AFTER_15_MINUTES = Instant.parse("2026-01-01T00:15:00Z");
    /** 「taro@example.com」のSHA-256。実装のhashで作ると、平文を渡す誤りに気付けないため、値で書く。 */
    static final String HASH = "3df36ef44a86ba6433126b5899410e5cd481163a0f05fa83eef3edf60abe58ac";

    final LoginAttemptMapper attempts = mock(LoginAttemptMapper.class);
    final LoginAttemptService service = new LoginAttemptService(attempts, Clock.fixed(NOW, ZoneOffset.UTC));

    @Test
    void 期限切れの行を掃除してからハッシュで数え5回までと15分後の期限を渡す() {
        when(attempts.count(HASH, 5, NOW, AFTER_15_MINUTES)).thenReturn(1);

        assertThat(service.tryStart("taro@example.com")).isTrue();
        InOrder order = inOrder(attempts);
        order.verify(attempts).deleteExpired(NOW);
        order.verify(attempts).count(HASH, 5, NOW, AFTER_15_MINUTES);
    }

    @Test
    void 数えられなければfalseを返す() {
        when(attempts.count(HASH, 5, NOW, AFTER_15_MINUTES)).thenReturn(0);

        assertThat(service.tryStart("taro@example.com")).isFalse();
    }

    @Test
    void 成功したら同じハッシュの行だけを消す() {
        service.reset("taro@example.com");

        verify(attempts).delete(HASH);
        verifyNoMoreInteractions(attempts);
    }
}
