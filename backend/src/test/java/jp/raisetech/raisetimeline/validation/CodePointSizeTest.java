package jp.raisetech.raisetimeline.validation;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.validation.Validation;
import jakarta.validation.Validator;
import java.util.List;
import org.junit.jupiter.api.Test;

class CodePointSizeTest {

    record Target(@CodePointSize(min = 2, max = 3, message = "x") String value) {}

    final Validator validator = Validation.buildDefaultValidatorFactory().getValidator();

    boolean valid(String value) {
        return validator.validate(new Target(value)).isEmpty();
    }

    @Test
    void コードポイントで数え下限と上限ちょうどを通す() {
        assertThat(valid("a")).isFalse();
        assertThat(valid("ab")).isTrue();
        assertThat(valid("abc")).isTrue();
        assertThat(valid("abcd")).isFalse();
        // 絵文字1つはUTF-16では2単位だが1文字と数える
        assertThat(valid("😀😀😀")).isTrue();
        assertThat(valid("😀😀😀😀")).isFalse();
        assertThat(valid("😀")).isFalse();
    }

    @Test
    void nullは対象外() {
        assertThat(valid(null)).isFalse();
    }
}
