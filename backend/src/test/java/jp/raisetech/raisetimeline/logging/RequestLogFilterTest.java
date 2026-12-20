package jp.raisetech.raisetimeline.logging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.entry;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.FilterChain;
import java.io.EOFException;
import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Stream;
import org.apache.catalina.connector.ClientAbortException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;
import org.springframework.web.servlet.HandlerMapping;

/** リクエストごとの記録の単体テスト（SpringとDBを使わない）。 */
class RequestLogFilterTest {

    static final String UUID_FORM = "[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}";

    @RegisterExtension
    final LogCapture logs = new LogCapture(RequestLogFilter.class);

    final RequestLogFilter filter = new RequestLogFilter();
    final MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/users/taro");
    final MockHttpServletResponse response = new MockHttpServletResponse();

    @AfterEach
    void clearMdc() {
        MDC.clear();
    }

    ILoggingEvent onlyEvent() {
        assertThat(logs.events()).hasSize(1);
        return logs.events().getFirst();
    }

    @Test
    void 処理中と完了の記録と応答に同じ番号を付け処理の後はMDCを空にする() throws Exception {
        AtomicReference<String> during = new AtomicReference<>();
        filter.doFilter(request, response, (req, res) -> {
            during.set(MDC.get("request_id"));
            MDC.put("user_id", "12");
            req.setAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE, "/api/users/{handle}");
            ((MockHttpServletResponse) res).setStatus(201);
        });

        String id = response.getHeader("X-Request-Id");
        assertThat(id).matches(UUID_FORM).isEqualTo(during.get());
        ILoggingEvent event = onlyEvent();
        assertThat(event.getLevel()).isEqualTo(Level.INFO);
        assertThat(event.getFormattedMessage()).isEqualTo("リクエストを処理しました");
        assertThat(event.getMDCPropertyMap()).containsOnly(entry("request_id", id), entry("user_id", "12"));
        Map<String, Object> fields = LogCapture.fields(event);
        assertThat(fields).containsOnlyKeys("event", "method", "path", "status", "duration_ms")
                .contains(entry("event", "request_completed"), entry("method", "GET"),
                        entry("path", "/api/users/{handle}"), entry("status", 201));
        assertThat((Long) fields.get("duration_ms")).isBetween(0L, 10_000L);
        assertThat(MDC.get("request_id")).isNull();
        assertThat(MDC.get("user_id")).isNull();
    }

    @Test
    void 外から送られた番号を使わない() throws Exception {
        request.addHeader("X-Request-Id", "from-outside");
        filter.doFilter(request, response, (req, res) -> {});

        assertThat(response.getHeaders("X-Request-Id")).singleElement().asString().matches(UUID_FORM);
        assertThat(onlyEvent().getMDCPropertyMap().get("request_id")).isEqualTo(response.getHeader("X-Request-Id"));
    }

    @Test
    void パスの型が決まらないときと何にでも当たる型のときはpathを書かない() throws Exception {
        filter.doFilter(request, response, (req, res) -> {});
        filter.doFilter(new MockHttpServletRequest("GET", "/api/secret"), new MockHttpServletResponse(),
                (req, res) -> req.setAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE, "/**"));

        assertThat(logs.events()).hasSize(2)
                .allSatisfy(e -> assertThat(LogCapture.fields(e)).isNotEmpty().doesNotContainKey("path"));
    }

    @Test
    void 想定外の例外は番号付きでERRORに残し500にする() throws Exception {
        IllegalStateException failure = new IllegalStateException("壊れた");
        filter.doFilter(request, response, (req, res) -> {
            throw failure;
        });

        assertThat(response.getStatus()).isEqualTo(500);
        List<ILoggingEvent> events = logs.events();
        assertThat(events).extracting(ILoggingEvent::getLevel).containsExactly(Level.ERROR, Level.INFO);
        assertThat(events.getFirst().getThrowableProxy().getMessage()).isEqualTo("壊れた");
        assertThat(LogCapture.fields(events.getLast())).containsEntry("status", 500);
        assertThat(events).allSatisfy(e -> assertThat(e.getMDCPropertyMap())
                .containsEntry("request_id", response.getHeader("X-Request-Id")));
        assertThat(MDC.get("request_id")).isNull();
    }

    @Test
    void 応答を送り始めた後の例外はERRORに残してそのまま投げ送った状態コードを書く() {
        IllegalStateException failure = new IllegalStateException("途中で壊れた");
        FilterChain chain = (req, res) -> {
            res.flushBuffer();
            throw failure;
        };

        assertThatThrownBy(() -> filter.doFilter(request, response, chain)).isSameAs(failure);
        assertThat(logs.events()).extracting(ILoggingEvent::getLevel).containsExactly(Level.ERROR, Level.INFO);
        assertThat(LogCapture.fields(logs.events().getLast())).containsEntry("status", 200);
    }

    static Stream<IOException> disconnected() {
        return Stream.of(new ClientAbortException(new IOException("Broken pipe")),
                new AsyncRequestNotUsableException("応答を使えない"));
    }

    @ParameterizedTest
    @MethodSource("disconnected")
    void 利用者側の切断はERRORにも500にもしない(IOException abort) {
        assertThatThrownBy(() -> filter.doFilter(request, response, (req, res) -> {
            throw abort;
        })).isSameAs(abort);
        assertThat(onlyEvent().getLevel()).isEqualTo(Level.INFO);
        assertThat(LogCapture.fields(onlyEvent())).containsEntry("status", 400);
        assertThat(MDC.get("request_id")).isNull();
    }

    @Test
    void 応答を送り始めた後の切断は送った状態コードを書く() {
        assertThatThrownBy(() -> filter.doFilter(request, response, (req, res) -> {
            res.flushBuffer();
            throw new ClientAbortException();
        })).isInstanceOf(ClientAbortException.class);
        assertThat(onlyEvent().getLevel()).isEqualTo(Level.INFO);
        assertThat(LogCapture.fields(onlyEvent())).containsEntry("status", 200);
    }

    @Test
    void 利用者との通信ではないEOFは切断とみなさずERRORに残す() throws Exception {
        filter.doFilter(request, response, (req, res) -> {
            throw new EOFException("別の通信");
        });

        assertThat(response.getStatus()).isEqualTo(500);
        assertThat(logs.events()).extracting(ILoggingEvent::getLevel).containsExactly(Level.ERROR, Level.INFO);
    }

    @Test
    void Errorでも500として記録しMDCを空にする() {
        StackOverflowError error = new StackOverflowError();

        assertThatThrownBy(() -> filter.doFilter(request, response, (req, res) -> {
            throw error;
        })).isSameAs(error);
        assertThat(LogCapture.fields(onlyEvent())).containsEntry("status", 500);
        assertThat(MDC.get("request_id")).isNull();
    }

    @Test
    void エラーの応答への回し直しでは同じ番号を使い完了を二重に書かない() throws Exception {
        filter.doFilter(request, response, (req, res) -> ((MockHttpServletResponse) res).sendError(400));
        request.setDispatcherType(DispatcherType.ERROR);
        AtomicReference<String> during = new AtomicReference<>();
        filter.doFilter(request, response, (req, res) -> during.set(MDC.get("request_id")));

        assertThat(during.get()).isNotNull().isEqualTo(response.getHeader("X-Request-Id"));
        assertThat(LogCapture.fields(onlyEvent())).containsEntry("status", 400);
        assertThat(MDC.get("request_id")).isNull();
    }

    @ParameterizedTest
    @ValueSource(ints = {200, 503})
    void 健康確認は成功だけ記録しない(int status) throws Exception {
        filter.doFilter(new MockHttpServletRequest("GET", "/api/health"), response,
                (req, res) -> ((MockHttpServletResponse) res).setStatus(status));

        assertThat(response.getHeader("X-Request-Id")).matches(UUID_FORM);
        assertThat(logs.events()).hasSize(status == 200 ? 0 : 1);
    }
}
