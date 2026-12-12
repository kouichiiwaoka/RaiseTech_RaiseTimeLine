package jp.raisetech.raisetimeline.auth;

/**
 * 登録・ログイン・refreshの応答。アクセストークンと自分の情報を返す。リフレッシュトークンは本文に入れずCookieで返す。
 *
 * @param expiresIn アクセストークンの残りの秒数
 */
public record AuthResponse(String accessToken, String tokenType, long expiresIn, MeResponse user) {

    static AuthResponse of(String accessToken, long expiresIn, MeResponse user) {
        return new AuthResponse(accessToken, "Bearer", expiresIn, user);
    }
}
