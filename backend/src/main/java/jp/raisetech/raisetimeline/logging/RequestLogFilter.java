package jp.raisetech.raisetimeline.logging;

import jakarta.servlet.DispatcherType;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import jp.raisetech.raisetimeline.error.ClientDisconnect;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.slf4j.spi.LoggingEventBuilder;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerMapping;

/**
 * リクエストごとに番号を付け、終わるたびに1行を記録する（docs/design/monitoring-design.md「ログの設計」）。
 * 認証で断ったリクエストも記録するため、Spring Securityを含むほかのフィルターより外側で動かす。
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class RequestLogFilter extends OncePerRequestFilter {

    public static final String REQUEST_ID_HEADER = "X-Request-Id";
    static final String REQUEST_ID = "request_id";
    /** ログイン中のユーザーの番号。SecurityConfigが認証の後に入れ、このフィルターが最後に消す。 */
    public static final String USER_ID = "user_id";

    private static final Logger log = LoggerFactory.getLogger(RequestLogFilter.class);
    private static final String REQUEST_ID_ATTRIBUTE = RequestLogFilter.class.getName() + ".requestId";
    private static final String HEALTH_PATH = "/api/health";
    /** 存在しないパスなど、ほかのどれにも当たらないときの型。 */
    private static final String CATCH_ALL_PATTERN = "/**";

    /** /error への回し直しの間に出たログにも番号を付けるため、そのときも動かす。 */
    @Override
    protected boolean shouldNotFilterErrorDispatch() {
        return false;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        try {
            if (request.getDispatcherType() == DispatcherType.ERROR
                    && request.getAttribute(REQUEST_ID_ATTRIBUTE) instanceof String id) {
                // 完了の行は最初の処理で書いたため、ここでは書かない
                MDC.put(REQUEST_ID, id);
                chain.doFilter(request, response);
                return;
            }
            // 外から送られた値は使わない。ログの行を偽れてしまうため
            String id = UUID.randomUUID().toString();
            MDC.put(REQUEST_ID, id);
            request.setAttribute(REQUEST_ID_ATTRIBUTE, id);
            response.setHeader(REQUEST_ID_HEADER, id);
            handle(request, response, chain);
        } finally {
            // スレッドは次のリクエストで使い回される
            MDC.remove(REQUEST_ID);
            MDC.remove(USER_ID);
        }
    }

    private void handle(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        long start = System.nanoTime();
        boolean thrown = true;
        try {
            chain.doFilter(request, response);
            thrown = false;
        } catch (ServletException | IOException | RuntimeException e) {
            if (ClientDisconnect.isCauseOf(e)) {
                // 利用者側の切断はサーバーの異常ではないため、500として数えさせない
                thrown = false;
                if (!response.isCommitted()) {
                    // 誰にも届かないが、200と残さないため（ApiExceptionHandlerと同じ）
                    response.setStatus(HttpServletResponse.SC_BAD_REQUEST);
                }
                throw e;
            }
            // ここで残さないと、Tomcatがフィルターの外で、番号の無いERRORを出す
            log.error("想定外のエラー", e);
            if (response.isCommitted()) {
                throw e;
            }
            response.sendError(HttpServletResponse.SC_INTERNAL_SERVER_ERROR);
            thrown = false;
        } finally {
            // 例外のまま抜けるとTomcatが500にする。送り始めた後なら、送った状態コードは変わらない
            int status = thrown && !response.isCommitted()
                    ? HttpServletResponse.SC_INTERNAL_SERVER_ERROR : response.getStatus();
            logCompleted(request, status, TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start));
        }
    }

    private static void logCompleted(HttpServletRequest request, int status, long durationMs) {
        if (status == HttpServletResponse.SC_OK && HEALTH_PATH.equals(request.getRequestURI())) {
            return;
        }
        LoggingEventBuilder line = log.atInfo()
                .addKeyValue("event", "request_completed")
                .addKeyValue("method", request.getMethod());
        // 値の入ったパスは書かず、/api/users/{handle} のような型だけを書く
        Object pattern = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
        if (pattern != null && !CATCH_ALL_PATTERN.equals(pattern.toString())) {
            line = line.addKeyValue("path", pattern.toString());
        }
        line.addKeyValue("status", status).addKeyValue("duration_ms", durationMs).log("リクエストを処理しました");
    }
}
