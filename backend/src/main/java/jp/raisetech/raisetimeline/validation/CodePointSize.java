package jp.raisetech.raisetimeline.validation;

import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.Payload;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * 文字数をUnicodeのコードポイントで数えて確かめる（docs/design/functional-specification.md「入力のルール」）。
 * {@code @Size}はUTF-16の単位で数えるため、絵文字などを正しく数えられない。nullは対象外（{@code @NotNull}で確かめる）。
 */
@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = CodePointSize.Validator.class)
public @interface CodePointSize {

    int min() default 0;

    int max();

    String message();

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};

    class Validator implements ConstraintValidator<CodePointSize, String> {

        private int min;
        private int max;

        @Override
        public void initialize(CodePointSize annotation) {
            min = annotation.min();
            max = annotation.max();
        }

        @Override
        public boolean isValid(String value, ConstraintValidatorContext context) {
            if (value == null) {
                return true;
            }
            int count = value.codePointCount(0, value.length());
            return count >= min && count <= max;
        }
    }
}
