package jp.raisetech.raisetimeline.auth;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import java.util.regex.Pattern;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.error.ErrorResponse;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/** 登録できる人を限る、利用者に共通の招待コード（docs/design/requirements.md「公開の条件」）。値はログにも例外の文言にも書かない。 */
@Component
public final class InviteCode {

    static final ErrorResponse.FieldError MISSING = new ErrorResponse.FieldError("inviteCode", "招待コードを入力してください");
    static final ErrorResponse.FieldError WRONG = new ErrorResponse.FieldError("inviteCode", "招待コードが違います");

    /** 登録の試行の回数は制限しないため、推測できない長さを求める。 */
    private static final Pattern FORM = Pattern.compile("[0-9A-Za-z]{16,}");
    private static final String NAME = "app.signup.invite-code（環境変数APP_INVITE_CODE）";

    /** 正しい招待コード。nullなら確かめない（ローカルで未設定の場合）。 */
    private final byte[] expected;

    public InviteCode(SignupProperties properties) {
        String code = properties.inviteCode() == null ? "" : properties.inviteCode().strip();
        if (code.isEmpty()) {
            if (properties.requireInviteCode()) {
                throw new IllegalStateException(NAME + "を設定してください");
            }
            expected = null;
            return;
        }
        if (!FORM.matcher(code).matches()) {
            throw new IllegalStateException(NAME + "は半角の英数字で16文字以上にしてください");
        }
        expected = code.getBytes(StandardCharsets.UTF_8);
    }

    /** 入力が招待コードと一致しなければ、400の例外にする。貼り付けで付いた前後の空白は除く。 */
    public void check(String input) {
        if (expected == null) {
            return;
        }
        if (input == null || input.isBlank()) {
            throw rejected(MISSING);
        }
        // 一致した長さが応答の時間から分からないよう、String.equalsは使わない
        if (!MessageDigest.isEqual(expected, input.strip().getBytes(StandardCharsets.UTF_8))) {
            throw rejected(WRONG);
        }
    }

    private static ApiException rejected(ErrorResponse.FieldError error) {
        return new ApiException(HttpStatus.BAD_REQUEST, "入力内容を確かめてください", List.of(error));
    }
}
