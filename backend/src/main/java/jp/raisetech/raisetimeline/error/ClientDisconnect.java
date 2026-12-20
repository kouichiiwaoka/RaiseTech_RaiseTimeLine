package jp.raisetech.raisetimeline.error;

import org.apache.catalina.connector.ClientAbortException;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;

/**
 * 利用者側の切断（画面を閉じた、通信が切れたなど）の見分け方。サーバーの異常ではないため、ERRORに残さない。
 *
 * <p>SpringのDisconnectedClientHelperは使わない。EOFExceptionや「connection reset by peer」の文言でも切断とみなし、
 * DBとの接続が切れた異常（CannotCreateTransactionExceptionなど）を見落とすため。利用者との通信でだけ投げられる型で決める。
 */
public final class ClientDisconnect {

    private ClientDisconnect() {}

    /** 例外そのものか、その原因のどこかが、利用者との通信が切れたことを示すか。 */
    public static boolean isCauseOf(Throwable thrown) {
        for (Throwable t = thrown; t != null; t = t.getCause()) {
            if (t instanceof ClientAbortException || t instanceof AsyncRequestNotUsableException) {
                return true;
            }
        }
        return false;
    }
}
