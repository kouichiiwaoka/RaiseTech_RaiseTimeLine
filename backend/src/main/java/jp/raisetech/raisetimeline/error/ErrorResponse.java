package jp.raisetech.raisetimeline.error;

import java.util.List;

/**
 * エラーの応答の共通の形。
 *
 * @param message 画面に出せる短い説明
 * @param errors 項目ごとの理由。項目に関係しないエラーでは空
 */
public record ErrorResponse(String message, List<FieldError> errors) {

    public ErrorResponse {
        errors = errors == null ? List.of() : List.copyOf(errors);
    }

    public static ErrorResponse of(String message) {
        return new ErrorResponse(message, List.of());
    }

    /**
     * 項目ごとの理由。
     *
     * @param field リクエストの項目名
     * @param message 理由
     */
    public record FieldError(String field, String message) {}
}
