package jp.raisetech.raisetimeline.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

/** ログインのリクエスト。空・欠け・長すぎるメールアドレスだけを400にし、それ以外の不一致はすべて401にする。 */
public record LoginRequest(
        @NotBlank(message = "メールアドレスを入力してください")
        @Size(max = 254, message = "メールアドレスは254文字までです")
        String email,
        @NotEmpty(message = "パスワードを入力してください") String password) {}
