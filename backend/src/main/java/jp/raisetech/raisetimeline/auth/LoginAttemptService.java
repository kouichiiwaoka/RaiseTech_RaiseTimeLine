package jp.raisetech.raisetimeline.auth;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.springframework.stereotype.Service;

/**
 * 同じメールアドレスへのログインの試行を数え、失敗が続いたらしばらく断る（docs/design/functional-specification.md「ログイン」）。
 *
 * <p>パスワードの照合の前に1回分を数え、成功したら消す。照合の後に数えると、同時に届いた分を断れないため。
 * どの文も1つずつ確定させる。呼ぶ側も含めて@Transactionalを付けない。付けると、401の例外で数えた分が取り消され、
 * 掃除と数える処理の行のロックが、ほかのログインとデッドロックすることもある。
 */
@Service
public class LoginAttemptService {

    /** 続けて失敗できる回数。 */
    static final int MAX_FAILURES = 5;
    /** 断る時間。最後に数えた試行からこの時間が過ぎると、0回に戻る。 */
    static final Duration LOCK = Duration.ofMinutes(15);

    private final LoginAttemptMapper attempts;
    private final Clock clock;

    public LoginAttemptService(LoginAttemptMapper attempts, Clock clock) {
        this.attempts = attempts;
        this.clock = clock;
    }

    /** 1回分を数える。もう試せなければ、数えずにfalseを返す。メールアドレスは小文字に直したものを渡す。 */
    public boolean tryStart(String email) {
        Instant now = clock.instant();
        // 登録の無いメールアドレスの行も入るため、期限切れの行をここで掃除する
        attempts.deleteExpired(now);
        return attempts.count(RefreshTokenService.hash(email), MAX_FAILURES, now, now.plus(LOCK)) > 0;
    }

    /** ログインに成功したら、0回に戻す。 */
    public void reset(String email) {
        attempts.delete(RefreshTokenService.hash(email));
    }
}
