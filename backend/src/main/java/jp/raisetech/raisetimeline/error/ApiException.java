package jp.raisetech.raisetimeline.error;

import java.util.List;
import org.springframework.http.HttpStatus;

/** 処理の中で、決まった状態コードとエラーの応答を返すための例外。409の重複や404などに使う。 */
public class ApiException extends RuntimeException {

    private final HttpStatus status;
    private final List<ErrorResponse.FieldError> errors;

    public ApiException(HttpStatus status, String message) {
        this(status, message, List.of());
    }

    public ApiException(HttpStatus status, String message, List<ErrorResponse.FieldError> errors) {
        super(message);
        this.status = status;
        this.errors = List.copyOf(errors);
    }

    public HttpStatus getStatus() {
        return status;
    }

    public List<ErrorResponse.FieldError> getErrors() {
        return errors;
    }
}
