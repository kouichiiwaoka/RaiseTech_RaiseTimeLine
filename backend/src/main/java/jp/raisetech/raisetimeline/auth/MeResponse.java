package jp.raisetech.raisetimeline.auth;

import jp.raisetech.raisetimeline.user.User;

/** ログイン中の自分の情報。本人にだけ返すためメールアドレスを含める。パスワードとハッシュは含めない。 */
public record MeResponse(long id, String email, String handle, String displayName) {

    static MeResponse of(User user) {
        return new MeResponse(user.id(), user.email(), user.handle(), user.displayName());
    }
}
