package jp.raisetech.raisetimeline.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import jp.raisetech.raisetimeline.MapperTest;
import jp.raisetech.raisetimeline.TestRows;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

@MapperTest
class LoginAttemptMapperTest {

    static final Instant NOW = Instant.parse("2026-01-01T00:00:00Z");
    static final Instant EXPIRES = NOW.plusSeconds(900);
    static final String A = "a".repeat(64);
    static final String B = "b".repeat(64);

    @Autowired
    LoginAttemptMapper attempts;

    @Autowired
    TestRows rows;

    int count(String hash, Instant now) {
        return attempts.count(hash, 3, now, now.plusSeconds(900));
    }

    void assertRow(String hash, int count, Instant expiresAt) {
        assertThat(rows.count("login_attempts", "email_hash = ? AND attempts = ? AND expires_at = CAST(? AS timestamptz)",
                hash, count, expiresAt.toString())).isEqualTo(1);
    }

    @Test
    void 上限まで数えて期限を延ばしその次は何も変えずに0を返す() {
        assertThat(count(A, NOW)).isEqualTo(1);
        assertRow(A, 1, EXPIRES);
        assertThat(count(A, NOW.plusSeconds(1))).isEqualTo(1);
        assertThat(count(A, NOW.plusSeconds(2))).isEqualTo(1);
        assertRow(A, 3, EXPIRES.plusSeconds(2));

        assertThat(count(A, NOW.plusSeconds(3))).isZero();
        assertRow(A, 3, EXPIRES.plusSeconds(2));
        // ほかのメールアドレスには影響しない
        assertThat(count(B, NOW.plusSeconds(3))).isEqualTo(1);
    }

    @Test
    void 期限の直前までは断り期限ちょうどから1回目に数え直す() {
        for (int i = 0; i < 3; i++) {
            count(A, NOW);
        }
        assertThat(count(A, EXPIRES.minusMillis(1))).isZero();
        assertThat(count(A, EXPIRES)).isEqualTo(1);
        assertRow(A, 1, EXPIRES.plusSeconds(900));
    }

    @Test
    void 上限の前でも期限が切れたら1回目に数え直す() {
        count(A, NOW);
        count(A, NOW);
        assertThat(count(A, EXPIRES)).isEqualTo(1);
        assertRow(A, 1, EXPIRES.plusSeconds(900));
    }

    @Test
    void 消すのは指定した行だけ() {
        count(A, NOW);
        count(B, NOW);
        attempts.delete(A);
        assertThat(rows.count("login_attempts", "email_hash = ?", A)).isZero();
        assertThat(rows.count("login_attempts", "email_hash = ?", B)).isEqualTo(1);
    }

    @Test
    void 掃除は期限ちょうどから消し期限内の行を残す() {
        count(A, NOW);
        count(B, NOW.plusMillis(1));
        attempts.deleteExpired(EXPIRES);
        assertThat(rows.count("login_attempts", "email_hash = ?", A)).isZero();
        assertThat(rows.count("login_attempts", "email_hash = ?", B)).isEqualTo(1);
    }
}
