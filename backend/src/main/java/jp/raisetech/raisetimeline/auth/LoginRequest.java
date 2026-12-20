package jp.raisetech.raisetimeline.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * ログインのリクエスト。空・欠けと、長すぎるかNULを含むメールアドレスだけを400にし、それ以外の不一致はすべて401にする。
 * PostgreSQLはNUL（U+0000）を含む文字列を検索できず、断らないと500になる。
 */
public record LoginRequest(
        @NotBlank(message = "メールアドレスを入力してください")
        @Size(max = 254, message = "メールアドレスは254文字までです")
        @Pattern(regexp = "[^\\x00]*", message = "メールアドレスの形式で入力してください")
        String email,
        @NotEmpty(message = "パスワードを入力してください") String password) {}
