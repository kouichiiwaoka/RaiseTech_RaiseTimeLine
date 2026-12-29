package jp.raisetech.raisetimeline.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 登録の制限の設定（application.ymlのapp.signup）。形は{@link InviteCode}が確かめる。
 * ここで例外にすると、Spring Bootが起動の失敗の説明に値を書くことがあるため。
 *
 * @param inviteCode 登録に要る、利用者に共通の招待コード。空ならrequireInviteCodeに従う
 * @param requireInviteCode trueなら、招待コードが空のときに起動を止める。falseなら、空のときは確かめずに登録させる（ローカル用）
 */
@ConfigurationProperties("app.signup")
public record SignupProperties(String inviteCode, boolean requireInviteCode) {
}
