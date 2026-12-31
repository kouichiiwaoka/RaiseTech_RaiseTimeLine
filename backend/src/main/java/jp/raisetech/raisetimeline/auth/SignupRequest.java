package jp.raisetech.raisetimeline.auth;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import jp.raisetech.raisetimeline.validation.CodePointSize;
import jp.raisetech.raisetimeline.validation.VisibleText;

/**
 * 登録のリクエスト。ルールは docs/design/functional-specification.md「入力のルール」。
 * 表示名は前後の空白と改行を取り除いてから確かめ、その形で保存する。
 * 招待コードは、要るかどうかが設定で変わるため、ここでは確かめずInviteCodeに任せる。
 * PostgreSQLの文字列はNUL（U+0000）を保存できないため、入力の誤りとして断る。
 */
public record SignupRequest(
        @NotBlank(message = "メールアドレスを入力してください")
        @Size(max = 254, message = "メールアドレスは254文字までです")
        @Pattern(regexp = "[\\x21-\\x7E]*", message = "メールアドレスの形式で入力してください")
        @Email(message = "メールアドレスの形式で入力してください")
        String email,

        @NotNull(message = "パスワードを入力してください")
        @Pattern(regexp = "[\\x21-\\x7E]{8,72}", message = "パスワードは半角の英字・数字・記号で8文字以上72文字までです")
        String password,

        @NotNull(message = "ユーザーIDを入力してください")
        @Pattern(regexp = "[a-z0-9_]{3,15}", message = "ユーザーIDは半角の英小文字・数字・_で3文字以上15文字までです")
        String handle,

        @NotBlank(message = "表示名を入力してください")
        @VisibleText(message = "表示名を入力してください")
        @CodePointSize(max = 30, message = "表示名は30文字までです")
        @Pattern(regexp = "[^\\r\\n\\x00]*", message = "表示名に改行や使えない文字は使えません")
        String displayName,

        String inviteCode) {

    public SignupRequest {
        displayName = displayName == null ? null : displayName.strip();
    }
}
