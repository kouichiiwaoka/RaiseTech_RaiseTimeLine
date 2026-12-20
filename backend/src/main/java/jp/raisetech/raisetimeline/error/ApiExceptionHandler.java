package jp.raisetech.raisetimeline.error;

import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import org.apache.tomcat.util.http.InvalidParameterException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.TypeMismatchException;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;

/**
 * 例外をエラーの応答の共通の形（{@link ErrorResponse}）に変える。
 * 401・403はSpring Securityを入れるときに同じ形で返すようにする。
 */
@RestControllerAdvice
public class ApiExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

    @ExceptionHandler(ApiException.class)
    public ResponseEntity<ErrorResponse> handleApi(ApiException e) {
        return respond(e.getStatus(), new ErrorResponse(e.getMessage(), e.getErrors()));
    }

    /**
     * エラーの応答を作る。リクエストのAcceptがJSONを受け付けなくても、JSONと決めて書く。
     * 決めないと、書けずにSpringの標準の処理へ移り、元の例外の文言（送られたパスワードなど）がWARNで出る。状態コードも406に変わる。
     */
    static ResponseEntity<ErrorResponse> respond(HttpStatusCode status, ErrorResponse body) {
        return ResponseEntity.status(status).contentType(MediaType.APPLICATION_JSON).body(body);
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ErrorResponse> handleValidation(MethodArgumentNotValidException e) {
        List<ErrorResponse.FieldError> errors = e.getBindingResult().getFieldErrors().stream()
                .map(f -> new ErrorResponse.FieldError(f.getField(), f.getDefaultMessage()))
                .toList();
        return respond(HttpStatus.BAD_REQUEST, new ErrorResponse("入力内容を確かめてください", errors));
    }

    /**
     * JSONが読めない、パラメーターの型が違う（数値の所に文字など）、パラメーターの%の書き方が壊れている（?q=%zzなど）。
     * 例外の文言に送られた値が入るため、ログに残さない。
     */
    @ExceptionHandler({HttpMessageNotReadableException.class, TypeMismatchException.class, InvalidParameterException.class})
    public ResponseEntity<ErrorResponse> handleUnreadable(Exception e) {
        return respond(HttpStatus.BAD_REQUEST, ErrorResponse.of("リクエストの形が正しくありません"));
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<ErrorResponse> handleTooLarge(MaxUploadSizeExceededException e) {
        return respond(HttpStatus.CONTENT_TOO_LARGE, ErrorResponse.of("画像は1枚5MBまで、全体で25MBまでです"));
    }

    /** multipartの形が壊れていて読めない（境界の欠落など）。上限超えは上のhandleTooLargeが先に受ける。 */
    @ExceptionHandler(MultipartException.class)
    public ResponseEntity<ErrorResponse> handleBrokenMultipart(MultipartException e) {
        return respond(HttpStatus.BAD_REQUEST, ErrorResponse.of("リクエストの形が正しくありません"));
    }

    /**
     * Springが状態コードを決めている例外（無いパス、許されないメソッド、Content-Typeの違い、パラメーターの不足など）は
     * org.springframework.web.ErrorResponse を実装している。状態コードと、405のAllowなどのヘッダーはSpringの決めたものを使い、
     * 本文だけを共通の形にする。それ以外は想定外のエラーとして500を返す。
     * 利用者側の切断は、ログに残さず応答も作らない（nullを返すと、Springは何も書かずに終える）。
     */
    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponse> handleOthers(Exception e, HttpServletResponse response) {
        if (ClientDisconnect.isCauseOf(e)) {
            if (!response.isCommitted()) {
                // 誰にも届かないが、リクエストのログに200と残さないため
                response.setStatus(HttpStatus.BAD_REQUEST.value());
            }
            return null;
        }
        if (e instanceof org.springframework.web.ErrorResponse spring) {
            HttpStatusCode status = spring.getStatusCode();
            if (status.is5xxServerError()) {
                log.error("サーバーのエラー", e);
            }
            return ResponseEntity.status(status).headers(spring.getHeaders()).contentType(MediaType.APPLICATION_JSON)
                    .body(ErrorResponse.of(messageFor(status)));
        }
        log.error("想定外のエラー", e);
        return respond(HttpStatus.INTERNAL_SERVER_ERROR, ErrorResponse.of(messageFor(HttpStatus.INTERNAL_SERVER_ERROR)));
    }

    /** 状態コードごとの、画面に出せる短い説明。内部の詳細は含めない。 */
    static String messageFor(HttpStatusCode status) {
        return switch (status.value()) {
            case 400 -> "リクエストの形が正しくありません";
            case 404 -> "見つかりません";
            case 405 -> "この操作はできません";
            case 406, 415 -> "対応していない形式です";
            case 413 -> "画像は1枚5MBまで、全体で25MBまでです";
            default -> status.is4xxClientError() ? "リクエストを処理できませんでした" : "サーバーでエラーが起きました";
        };
    }
}
