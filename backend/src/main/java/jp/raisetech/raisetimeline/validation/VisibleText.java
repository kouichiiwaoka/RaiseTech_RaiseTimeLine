package jp.raisetech.raisetimeline.validation;

import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.Payload;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import java.util.Arrays;

/**
 * 見える文字が1つ以上あることを確かめる（docs/design/functional-specification.md「入力のルール」）。
 * 空と空白だけの値は{@code @NotBlank}、NULは{@code @Pattern}に任せ、理由が2つ付かないようにする。
 */
@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = VisibleText.Validator.class)
public @interface VisibleText {

    String message();

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};

    class Validator implements ConstraintValidator<VisibleText, String> {

        /** 幅が無いか、空白に見える文字の範囲（始まりと終わり）。画面のfrontend/src/lib/text.tsと同じ表にする。 */
        private static final int[][] INVISIBLE = {
            {0x0000, 0x0020}, {0x007F, 0x00A0}, {0x00AD, 0x00AD}, {0x034F, 0x034F}, {0x061C, 0x061C}, {0x115F, 0x1160},
            {0x1680, 0x1680}, {0x17B4, 0x17B5}, {0x180B, 0x180F}, {0x2000, 0x200F}, {0x2028, 0x202F}, {0x205F, 0x206F},
            {0x2800, 0x2800}, {0x3000, 0x3000}, {0x3164, 0x3164}, {0xFE00, 0xFE0F}, {0xFEFF, 0xFEFF}, {0xFFA0, 0xFFA0},
            {0xFFF0, 0xFFF8}, {0x1BCA0, 0x1BCA3}, {0x1D173, 0x1D17A}, {0xE0000, 0xE0FFF},
        };

        @Override
        public boolean isValid(String value, ConstraintValidatorContext context) {
            return value == null || value.trim().isEmpty() || value.indexOf('\0') >= 0 || hasVisible(value);
        }

        /** 見える文字が1つでもあるか。 */
        public static boolean hasVisible(String text) {
            return text.codePoints().anyMatch(c -> Arrays.stream(INVISIBLE).noneMatch(r -> r[0] <= c && c <= r[1]));
        }
    }
}
