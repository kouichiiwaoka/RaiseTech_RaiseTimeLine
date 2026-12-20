package jp.raisetech.raisetimeline.error;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.RequestDispatcher;
import java.io.EOFException;
import java.io.IOException;
import java.net.SocketException;
import java.sql.SQLException;
import java.util.List;
import java.util.stream.Stream;
import org.apache.catalina.connector.ClientAbortException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotWritableException;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.web.ErrorResponseException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;

/**
 * 例外の変換の分岐を、Springを起動せずに直接呼んで確かめる。
 * 例外が実際にここへ届くことは、サーバーを起動するApiExceptionHandlerTestで確かめる。
 */
@ExtendWith(OutputCaptureExtension.class)
class ApiExceptionHandlerUnitTest {

    final ApiExceptionHandler handler = new ApiExceptionHandler();
    final MockHttpServletResponse response = new MockHttpServletResponse();

    // E-1
    @ParameterizedTest
    @CsvSource({
            "400, リクエストの形が正しくありません",
            "404, 見つかりません",
            "405, この操作はできません",
            "406, 対応していない形式です",
            "413, 画像は1枚5MBまで、全体で25MBまでです",  // 区切りは半角のカンマだけ
            "415, 対応していない形式です",
            "429, リクエストを処理できませんでした"})
    void Springが決めた4xxは状態コードごとの説明を返しログに残さない(int code, String message, CapturedOutput output) {
        ResponseEntity<ErrorResponse> res = handler.handleOthers(
                new ErrorResponseException(HttpStatusCode.valueOf(code)), response);

        assertThat(res.getStatusCode().value()).isEqualTo(code);
        assertThat(res.getBody()).isEqualTo(new ErrorResponse(message, List.of()));
        assertThat(output.getAll()).isEmpty();
    }

    // E-1
    @Test
    void Springが決めた5xxは状態コードを保ちログに残す(CapturedOutput output) {
        ResponseEntity<ErrorResponse> res = handler.handleOthers(
                new ErrorResponseException(HttpStatusCode.valueOf(503), new IllegalStateException("内部の秘密の詳細")), response);

        assertThat(res.getStatusCode().value()).isEqualTo(503);
        assertThat(res.getBody()).isEqualTo(new ErrorResponse("サーバーでエラーが起きました", List.of()));
        assertThat(output.getOut()).contains("サーバーのエラー").contains("内部の秘密の詳細");
    }

    // E-1
    @Test
    void Springが決めたヘッダーを引き継ぐ() {
        ResponseEntity<ErrorResponse> res = handler.handleOthers(
                new HttpRequestMethodNotSupportedException("DELETE", List.of("GET")), response);

        assertThat(res.getHeaders().getFirst(HttpHeaders.ALLOW)).isEqualTo("GET");
    }

    // E-2
    @Test
    void 想定外の例外は500で詳細を応答に出さずログに残す(CapturedOutput output) {
        ResponseEntity<ErrorResponse> res = handler.handleOthers(new IllegalStateException("内部の秘密の詳細"), response);

        assertThat(res.getStatusCode().value()).isEqualTo(500);
        assertThat(res.getBody()).isEqualTo(new ErrorResponse("サーバーでエラーが起きました", List.of()));
        assertThat(output.getOut()).contains("想定外のエラー").contains("内部の秘密の詳細");
    }

    static Stream<Exception> disconnected() {
        ClientAbortException abort = new ClientAbortException(new IOException("Broken pipe"));
        return Stream.of(abort, new HttpMessageNotWritableException("書けない", abort),
                new AsyncRequestNotUsableException("応答を使えない"));
    }

    @ParameterizedTest
    @MethodSource("disconnected")
    void 利用者側の切断は応答を作らずログに残さない(Exception e, CapturedOutput output) {
        assertThat(handler.handleOthers(e, response)).isNull();
        assertThat(response.getStatus()).isEqualTo(400);
        assertThat(output.getAll()).isEmpty();
    }

    @Test
    void 応答を送り始めた後の切断では状態コードを変えない() {
        response.setCommitted(true);
        assertThat(handler.handleOthers(new ClientAbortException(), response)).isNull();
        assertThat(response.getStatus()).isEqualTo(200);
    }

    /** 通信が切れた例外でも、相手が利用者ではないもの。切断と取り違えると、異常に気付けなくなる。 */
    static Stream<Exception> serverSideFailures() {
        return Stream.of(
                new CannotCreateTransactionException("DBにつながらない", new SQLException("I/O error", new EOFException())),
                new CannotCreateTransactionException("DBにつながらない",
                        new SQLException("I/O error", new SocketException("Connection reset by peer"))),
                new IOException("保存先から読めない"));
    }

    @ParameterizedTest
    @MethodSource("serverSideFailures")
    void DBや保存先との通信の失敗は利用者側の切断と取り違えない(Exception e, CapturedOutput output) {
        assertThat(handler.handleOthers(e, response).getStatusCode().value()).isEqualTo(500);
        assertThat(output.getOut()).contains("想定外のエラー");
    }

    // E-3
    @Test
    void 項目がnullなら空の一覧にする() {
        assertThat(new ErrorResponse("理由", null).errors()).isEmpty();
    }

    static ResponseEntity<ErrorResponse> fallback(Object statusCode) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setAttribute(RequestDispatcher.ERROR_STATUS_CODE, statusCode);
        return new FallbackErrorController().error(request);
    }

    // E-4
    @Test
    void MVCの外のエラーは届いた状態コードと説明を返す() {
        ResponseEntity<ErrorResponse> res = fallback(404);

        assertThat(res.getStatusCode().value()).isEqualTo(404);
        assertThat(res.getBody()).isEqualTo(new ErrorResponse("見つかりません", List.of()));
    }

    // E-4（nullは、/errorを直接開いたときなど状態コードが無い場合）
    @ParameterizedTest
    @NullSource
    @ValueSource(strings = "404")
    void MVCの外のエラーの状態コードが無いかIntegerでなければ500(Object statusCode) {
        ResponseEntity<ErrorResponse> res = fallback(statusCode);

        assertThat(res.getStatusCode().value()).isEqualTo(500);
        assertThat(res.getBody()).isEqualTo(new ErrorResponse("サーバーでエラーが起きました", List.of()));
    }
}
