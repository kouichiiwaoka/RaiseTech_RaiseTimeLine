package jp.raisetech.raisetimeline.auth;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * トークンの設定（application.ymlのapp.jwt）。
 *
 * @param secret アクセストークンの署名の鍵（base64で32バイト以上）。空ならrequireSecretに従う
 * @param requireSecret trueなら、鍵が空のときに起動を止める。falseなら起動ごとに乱数の鍵を作る（ローカル用）
 * @param accessTokenTtl アクセストークンの有効期間
 * @param refreshTokenTtl リフレッシュトークンの有効期間。作り直すたびにその時点から数え直す
 * @param cookieSecure リフレッシュトークンのCookieにSecureを付けるか（本番のHTTPSで付ける）
 */
@ConfigurationProperties("app.jwt")
public record JwtProperties(String secret, boolean requireSecret, Duration accessTokenTtl, Duration refreshTokenTtl,
        boolean cookieSecure) {
}
