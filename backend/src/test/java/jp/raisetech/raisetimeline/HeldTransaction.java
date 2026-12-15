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

    /** 2つのリクエストの応答。 */
    public record Both<A, B>(A first, B second) {}

    /**
     * lockSqlでロックだけを持ち、firstがそれを待ち、secondがfirstを待つのを確かめてからロックを放し、両方の結果を返す。
     * 2つのリクエストが重なる順番を決めて、どちらも本物の処理で動かす場合に使う。
     */
    public static <A, B> Both<A, B> releaseAfterBothWait(DataSource dataSource, String lockSql, Object[] args,
            Callable<A> first, Callable<B> second) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try (Connection held = dataSource.getConnection(); Connection watcher = dataSource.getConnection()) {
            held.setAutoCommit(false);
            try {
                try (PreparedStatement ps = held.prepareStatement(lockSql)) {
                    for (int i = 0; i < args.length; i++) {
                        ps.setObject(i + 1, args[i]);
                    }
                    try (ResultSet rs = ps.executeQuery()) {
                        if (!rs.next()) {
                            throw new AssertionError("ロックする行がありません");
                        }
                    }
                }
                Future<A> firstResult = pool.submit(first);
                int firstPid = waitUntilBlockedBy(watcher, pid(held));
                Future<B> secondResult = pool.submit(second);
                waitUntilBlockedBy(watcher, firstPid);
                held.rollback();
                return new Both<>(firstResult.get(WAIT.toSeconds(), TimeUnit.SECONDS),
                        secondResult.get(WAIT.toSeconds(), TimeUnit.SECONDS));
            } finally {
                held.rollback();
                held.setAutoCommit(true);
            }
        } finally {
            // 途中で失敗しても、ロックが放れたリクエストが終わるまで待つ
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

    /** heldPidの接続を待つ接続が現れるまで待ち、その接続の番号を返す。 */
    private static int waitUntilBlockedBy(Connection watcher, int heldPid) throws Exception {
        long deadline = System.nanoTime() + WAIT.toNanos();
        String sql = "SELECT pid FROM pg_stat_activity WHERE ? = ANY (pg_blocking_pids(pid))";
        while (System.nanoTime() < deadline) {
            try (PreparedStatement ps = watcher.prepareStatement(sql)) {
                ps.setInt(1, heldPid);
                try (ResultSet rs = ps.executeQuery()) {
                    if (rs.next()) {
                        return rs.getInt(1);
                    }
                }
            }
            Thread.sleep(20);
        }
        throw new AssertionError("リクエストがロックの待ちに入りませんでした");
    }
}
