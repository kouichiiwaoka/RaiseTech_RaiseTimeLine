package jp.raisetech.raisetimeline.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.error.ErrorResponse;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

/** 招待コードの確認と、設定の形の確認（SpringとDBを使わない）。 */
class InviteCodeTest {

    static final String CODE = "TestInviteCode01";

    static InviteCode inviteCode(String code, boolean require) {
        return new InviteCode(new SignupProperties(code, require));
    }

    static void assertRejected(String input, String message) {
        assertThatThrownBy(() -> inviteCode(CODE, true).check(input)).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(e.getStatus().value()).isEqualTo(400);
            assertThat(e.getErrors()).containsExactly(new ErrorResponse.FieldError("inviteCode", message));
        }).hasMessage("入力内容を確かめてください");
    }

    @ParameterizedTest
    @ValueSource(strings = {CODE, " " + CODE + "\n", "　" + CODE})
    void 一致すれば受け付け前後の空白は除く(String input) {
        assertThatCode(() -> inviteCode(CODE, true).check(input)).doesNotThrowAnyException();
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", " 　\n"})
    void 空か欠けは入力を求める(String input) {
        assertRejected(input, "招待コードを入力してください");
    }

    @ParameterizedTest
    @ValueSource(strings = {"TestInviteCode02", "testinvitecode01", "TestInviteCode0", "TestInviteCode011", "ＴestInviteCode01"})
    void 違う値は断る(String input) {
        assertRejected(input, "招待コードが違います");
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "何でもよい"})
    void 必須でなく未設定なら確かめない(String input) {
        assertThatCode(() -> inviteCode("", false).check(input)).doesNotThrowAnyException();
        assertThatCode(() -> inviteCode(null, false).check(input)).doesNotThrowAnyException();
    }

    @Test
    void 必須でなくても設定すれば確かめる() {
        assertThatThrownBy(() -> inviteCode(CODE, false).check("違う")).isInstanceOf(ApiException.class);
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", " "})
    void 必須なのに未設定なら作れない(String code) {
        assertThatThrownBy(() -> inviteCode(code, true)).isInstanceOf(IllegalStateException.class)
                .hasMessage("app.signup.invite-code（環境変数APP_INVITE_CODE）を設定してください");
    }

    @ParameterizedTest
    @ValueSource(strings = {"TestInviteCode1", "TestInviteCode_01", "招待コード招待コード招待コード招"})
    void 短いか英数字でない設定は必須でなくても値を出さずに断る(String code) {
        for (boolean require : new boolean[] {true, false}) {
            assertThatThrownBy(() -> inviteCode(code, require)).isInstanceOf(IllegalStateException.class)
                    .hasMessage("app.signup.invite-code（環境変数APP_INVITE_CODE）は半角の英数字で16文字以上にしてください");
        }
    }
}
