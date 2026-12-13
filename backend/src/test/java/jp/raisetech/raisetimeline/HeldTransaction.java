package jp.raisetech.raisetimeline;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;

/**
 * 同時に届いた操作の重なりを、スレッドの運に頼らず再現する。
 *
 * <p>別の接続で書き込みを確定しないまま保ち、その間にリクエストを送る。リクエストの側がロックの待ちに入ったことを
 * pg_blocking_pidsで確かめてから確定し、リクエストの応答を返す。失敗したときも、リクエストが終わるのを待ってから戻り、
 * 後のテストへ書き込みが漏れないようにする。
 */
public final class HeldTransaction {

    private static final Duration WAIT = Duration.ofSeconds(10);

    private HeldTransaction() {}

    /** sqlを確定せずに実行し、requestがロックを待つのを確かめてから確定して、requestの結果を返す。 */
    public static <T> T commitWhileWaiting(DataSource dataSource, String sql, Object[] args, Callable<T> request)
            throws Exception {
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try (Connection held = dataSource.getConnection(); Connection watcher = dataSource.getConnection()) {
            held.setAutoCommit(false);
            try {
                try (PreparedStatement ps = held.prepareStatement(sql)) {
                    for (int i = 0; i < args.length; i++) {
                        ps.setObject(i + 1, args[i]);
                    }
                    ps.executeUpdate();
                }
                int heldPid = pid(held);
                Future<T> result = pool.submit(request);
                waitUntilBlockedBy(watcher, heldPid);
                held.commit();
                return result.get(WAIT.toSeconds(), TimeUnit.SECONDS);
            } finally {
                if (!held.getAutoCommit()) {
                    held.rollback();
                    held.setAutoCommit(true);
                }
            }
        } finally {
            // ロールバックで待ちが解けたリクエストも、終わるまで待つ
            pool.shutdown();
            if (!pool.awaitTermination(WAIT.toSeconds(), TimeUnit.SECONDS)) {
                pool.shutdownNow();
            }
        }
    }

    private static int pid(Connection c) throws SQLException {
        try (PreparedStatement ps = c.prepareStatement("SELECT pg_backend_pid()"); ResultSet rs = ps.executeQuery()) {
            rs.next();
            return rs.getInt(1);
        }
    }

    private static void waitUntilBlockedBy(Connection watcher, int heldPid) throws Exception {
        long deadline = System.nanoTime() + WAIT.toNanos();
        String sql = "SELECT count(*) FROM pg_stat_activity WHERE ? = ANY (pg_blocking_pids(pid))";
        while (System.nanoTime() < deadline) {
            try (PreparedStatement ps = watcher.prepareStatement(sql)) {
                ps.setInt(1, heldPid);
                try (ResultSet rs = ps.executeQuery()) {
                    rs.next();
                    if (rs.getInt(1) > 0) {
                        return;
                    }
                }
            }
            Thread.sleep(20);
        }
        throw new AssertionError("リクエストがロックの待ちに入りませんでした");
    }
}
