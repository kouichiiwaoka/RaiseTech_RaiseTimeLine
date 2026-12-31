package jp.raisetech.raisetimeline.user;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jp.raisetech.raisetimeline.validation.CodePointSize;
import jp.raisetech.raisetimeline.validation.VisibleText;

/**
 * 自分の表示名と自己紹介の変更（docs/design/functional-specification.md「入力のルール」）。
 * どちらも前後の空白と改行を取り除いてから確かめ、その形で保存する。自己紹介は省略すると空にする。
 * PostgreSQLの文字列はNUL（U+0000）を保存できないため、入力の誤りとして断る。
 */
public record UpdateProfileRequest(
        @NotBlank(message = "表示名を入力してください")
        @VisibleText(message = "表示名を入力してください")
        @CodePointSize(max = 30, message = "表示名は30文字までです")
        @Pattern(regexp = "[^\\r\\n\\x00]*", message = "表示名に改行や使えない文字は使えません")
        String displayName,

        @CodePointSize(max = 160, message = "自己紹介は160文字までです")
        @Pattern(regexp = "[^\\x00]*", message = "自己紹介に使えない文字が含まれています")
        String bio) {

    public UpdateProfileRequest {
        displayName = displayName == null ? null : displayName.strip();
        bio = bio == null ? "" : bio.replace("\r\n", "\n").replace('\r', '\n').strip();
    }
}
