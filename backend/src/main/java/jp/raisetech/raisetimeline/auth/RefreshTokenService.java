package jp.raisetech.raisetimeline.auth;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;
import jp.raisetech.raisetimeline.logging.RequestLogFilter;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * リフレッシュトークンの発行・作り直し・失効。値は32バイトの乱数で、DBにはSHA-256のハッシュだけを保存する。
 * 作り直しのたびに古いトークンは使用済みになり、使用済みのトークンがもう一度来たら、盗まれたとみなして系列ごと失効させる。
 */
@Service
public class RefreshTokenService {

    /** 発行したトークン。tokenは利用者に渡す値で、DBには保存しない。 */
    public record Issued(String token, long userId, UUID familyId) {}

    private static final Logger log = LoggerFactory.getLogger(RefreshTokenService.class);
    private static final SecureRandom RANDOM = new SecureRandom();

    private final RefreshTokenMapper tokens;
    private final JwtProperties properties;
    private final Clock clock;

    public RefreshTokenService(RefreshTokenMapper tokens, JwtProperties properties, Clock clock) {
        this.tokens = tokens;
        this.properties = properties;
        this.clock = clock;
    }

    /** ログイン・登録で新しい系列を始める。 */
    @Transactional
    public Issued start(long userId) {
        return issue(userId, UUID.randomUUID(), clock.instant());
    }

    /**
     * トークンを作り直す。使えないトークンならnullを返す。
     * 再使用を見つけたときの系列の失効を確定させるため、例外ではなくnullで返してコミットする。
     * 新しいトークンの保存に失敗した場合は、例外で全体が戻り、古いトークンは使用済みにならない。
     */
    @Transactional
    public Issued rotate(String token) {
        if (token == null || token.isEmpty()) {
            return null;
        }
        RefreshTokenMapper.Row row = tokens.findByHashForUpdate(hash(token));
        Instant now = clock.instant();
        if (row == null || row.revokedAt() != null || !now.isBefore(row.expiresAt())) {
            return null;
        }
        if (row.usedAt() != null) {
            tokens.revokeFamily(row.familyId(), now);
            // アクセストークンを読まないパスのため、user_idはここで付ける
            log.atWarn().addKeyValue("event", "refresh_token_reused")
                    .addKeyValue(RequestLogFilter.USER_ID, Long.toString(row.userId()))
                    .log("使用済みのリフレッシュトークンが再び使われました");
            return null;
        }
        tokens.markUsed(row.id(), now);
        return issue(row.userId(), UUID.fromString(row.familyId()), now);
    }

    /** ログアウトで系列を失効させる。 */
    @Transactional
    public void revoke(UUID familyId) {
        // 同時のrefreshが足した新しい行も失効させるため、先に系列をロックしてから別の文で更新する
        tokens.lockFamily(familyId.toString());
        tokens.revokeFamily(familyId.toString(), clock.instant());
    }

    private Issued issue(long userId, UUID familyId, Instant now) {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        tokens.insert(userId, familyId.toString(), hash(token), now.plus(properties.refreshTokenTtl()));
        return new Issued(token, userId, familyId);
    }

    static String hash(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
