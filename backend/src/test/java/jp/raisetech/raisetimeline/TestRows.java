package jp.raisetech.raisetimeline;

import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Mapperのテストの準備と結果の確認に使う行の読み書き。確かめる対象のMapperに頼ると、
 * 壊れたMapperどうしで辻つまが合うことがあるため、SQLを直接実行する。
 */
public class TestRows {

    private final JdbcTemplate jdbc;

    public TestRows(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** メールアドレスは「handle@example.com」、表示名は「表示handle」にする。 */
    public long user(String handle) {
        return one(Long.class, "INSERT INTO users (email, password_hash, handle, display_name) VALUES (?, 'x', ?, ?) RETURNING id",
                handle + "@example.com", handle, "表示" + handle);
    }

    public long post(long userId) {
        return one(Long.class, "INSERT INTO posts (user_id, body) VALUES (?, '投稿') RETURNING id", userId);
    }

    public long comment(long postId, long userId) {
        return one(Long.class, "INSERT INTO comments (post_id, user_id, body) VALUES (?, ?, 'コメント') RETURNING id", postId, userId);
    }

    public void like(long postId, long userId) {
        jdbc.update("INSERT INTO likes (post_id, user_id) VALUES (?, ?)", postId, userId);
    }

    /** followerがfolloweeをフォローする。 */
    public long follow(long follower, long followee) {
        return one(Long.class, "INSERT INTO follows (follower_id, followee_id) VALUES (?, ?) RETURNING id", follower, followee);
    }

    public long count(String table, String where, Object... args) {
        return one(Long.class, "SELECT count(*) FROM " + table + " WHERE " + where, args);
    }

    /** 1行1列の値を読む。 */
    public <T> T one(Class<T> type, String sql, Object... args) {
        return jdbc.queryForObject(sql, type, args);
    }
}
