package jp.raisetech.raisetimeline.validation;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

/** 画面のfrontend/src/lib/text.test.tsと同じ入力で確かめ、判定がずれないようにする。 */
class VisibleTextTest {

    @ParameterizedTest
    @ValueSource(ints = {0x20, 0x3000, 0x85, 0xA0, 0x2007, 0x202F, 0xAD, 0x200B, 0x200D, 0x2060, 0xFEFF, 0xFE0F,
        0x3164, 0xFFA0, 0x115F, 0x2800, 0xE0020})
    void 見えない文字だけなら見える文字が無いと判定する(int codePoint) {
        String one = Character.toString(codePoint);
        assertThat(VisibleText.Validator.hasVisible(one)).isFalse();
        assertThat(VisibleText.Validator.hasVisible(one + "\n" + one)).isFalse();
        assertThat(VisibleText.Validator.hasVisible(one + "あ" + one)).isTrue();
    }

    /** 表の範囲ごとの、始まりと終わり。 */
    @ParameterizedTest
    @CsvSource({"0x0000,0x0020", "0x007F,0x00A0", "0x00AD,0x00AD", "0x034F,0x034F", "0x061C,0x061C", "0x115F,0x1160",
        "0x1680,0x1680", "0x17B4,0x17B5", "0x180B,0x180F", "0x2000,0x200F", "0x2028,0x202F", "0x205F,0x206F",
        "0x2800,0x2800", "0x3000,0x3000", "0x3164,0x3164", "0xFE00,0xFE0F", "0xFEFF,0xFEFF", "0xFFA0,0xFFA0",
        "0xFFF0,0xFFF8", "0x1BCA0,0x1BCA3", "0x1D173,0x1D17A", "0xE0000,0xE0FFF"})
    void 範囲の両端は見えずその外側は見えると判定する(int from, int to) {
        assertThat(VisibleText.Validator.hasVisible(Character.toString(from) + Character.toString(to))).isFalse();
        if (from > 0) {
            assertThat(VisibleText.Validator.hasVisible(Character.toString(from - 1))).isTrue();
        }
        assertThat(VisibleText.Validator.hasVisible(Character.toString(to + 1))).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"a", "あ", "!", "👨‍👩‍👧", "❤️", "1️⃣", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "⠁", "か\u3099", "한"})
    void 絵文字や点字や結合文字は見える文字と判定する(String text) {
        assertThat(VisibleText.Validator.hasVisible(text)).isTrue();
    }

    @Test
    void 無い値と空とNULはほかの検証に任せて通す() {
        VisibleText.Validator validator = new VisibleText.Validator();
        assertThat(validator.isValid(null, null)).isTrue();
        assertThat(validator.isValid("", null)).isTrue();
        assertThat(validator.isValid("\0", null)).isTrue();
        assertThat(validator.isValid("\u200B", null)).isFalse();
    }
}
