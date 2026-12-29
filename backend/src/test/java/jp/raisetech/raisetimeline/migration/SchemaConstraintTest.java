package jp.raisetech.raisetimeline.migration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/** V1のマイグレーションで、表・索引・制約がDB設計書のとおりにできているかを確かめる。各テストは最後にロールバックする。 */
@SpringBootTest
@Import(TestcontainersConfiguration.class)
@Transactional
class SchemaConstraintTest {

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    PlatformTransactionManager txManager;

    /**
     * 制約違反で拒否されることを確かめる。違反するとPostgreSQLはトランザクション全体を使えなくするため、
     * セーブポイント（入れ子のトランザクション）の中で実行し、違反した分だけを戻す。
     */
    void assertRejected(Runnable insert) {
        TransactionTemplate nested = new TransactionTemplate(txManager);
        nested.setPropagationBehavior(TransactionDefinition.PROPAGATION_NESTED);
        assertThatThrownBy(() -> nested.executeWithoutResult(s -> insert.run()))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    long insertUser(String email, String handle) {
        return jdbc.queryForObject(
                "INSERT INTO users (email, password_hash, handle, display_name) VALUES (?, 'x', ?, '確認用') RETURNING id",
                Long.class, email, handle);
    }

    long insertPost(long userId) {
        return jdbc.queryForObject(
                "INSERT INTO posts (user_id, body) VALUES (?, '確認用の投稿') RETURNING id", Long.class, userId);
    }

    @Test
    void マイグレーションで8つの表と索引ができセッションの表は残らない() {
        List<String> tables = jdbc.queryForList(
                "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name <> 'flyway_schema_history'"
                        + " ORDER BY table_name",
                String.class);
        // V2で作ったspring_sessionの表は、V3で消してrefresh_tokensに置き換える
        assertThat(tables).containsExactly("comments", "follows", "likes", "login_attempts", "post_images", "posts",
                "refresh_tokens", "users");

        List<String> indexes = jdbc.queryForList(
                "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname LIKE '%\\_id\\_id\\_idx'", String.class);
        assertThat(indexes).containsExactlyInAnyOrder(
                "comments_post_id_id_idx", "posts_user_id_id_idx", "follows_follower_id_id_idx", "follows_followee_id_id_idx");
    }

    @Test
    void 正しい値のユーザーは登録でき自己紹介は空文字になる() {
        long id = insertUser("taro@example.com", "taro_01");
        assertThat(jdbc.queryForObject("SELECT bio FROM users WHERE id = ?", String.class, id)).isEmpty();
    }

    @Test
    void メールアドレスに大文字があると拒否される() {
        assertRejected(() -> insertUser("Taro@example.com", "taro_01"));
    }

    @Test
    void ユーザーIDが規則に合わないと拒否される() {
        assertRejected(() -> insertUser("a@example.com", "ab"));
        assertRejected(() -> insertUser("b@example.com", "Taro"));
        assertRejected(() -> insertUser("c@example.com", "abcdefghijklmnop"));
    }

    @Test
    void メールアドレスとユーザーIDの重複は拒否される() {
        insertUser("taro@example.com", "taro_01");
        assertRejected(() -> insertUser("taro@example.com", "taro_02"));
        assertRejected(() -> insertUser("jiro@example.com", "taro_01"));
    }

    @Test
    void 表示名と投稿の本文が空だと拒否される() {
        assertRejected(() -> jdbc.update(
                "INSERT INTO users (email, password_hash, handle, display_name) VALUES ('c@example.com', 'x', 'ccc', '')"));
        long userId = insertUser("taro@example.com", "taro_01");
        assertRejected(() -> jdbc.update("INSERT INTO posts (user_id, body) VALUES (?, '')", userId));
    }

    @Test
    void 存在しないユーザーの投稿は拒否される() {
        assertRejected(() -> insertPost(999_999));
    }

    @Test
    void 画像の並び順は1から4までで投稿ごとに一意_種類はjpegとpngだけ() {
        long postId = insertPost(insertUser("taro@example.com", "taro_01"));
        String sql = "INSERT INTO post_images (post_id, position, storage_key, content_type, width, height) VALUES (?, ?, ?, ?, 10, 10)";
        jdbc.update(sql, postId, 4, "k4", "image/png");
        assertRejected(() -> jdbc.update(sql, postId, 5, "k5", "image/png"));
        assertRejected(() -> jdbc.update(sql, postId, 4, "k6", "image/png"));
        assertRejected(() -> jdbc.update(sql, postId, 1, "k7", "image/gif"));
    }

    @Test
    void 自分へのフォローと二重のフォローは拒否される() {
        long a = insertUser("a@example.com", "aaa");
        long b = insertUser("b@example.com", "bbb");
        String sql = "INSERT INTO follows (follower_id, followee_id) VALUES (?, ?)";
        jdbc.update(sql, a, b);
        assertRejected(() -> jdbc.update(sql, a, a));
        assertRejected(() -> jdbc.update(sql, a, b));
    }

    @Test
    void 投稿を消すと画像といいねとコメントも消える() {
        long userId = insertUser("taro@example.com", "taro_01");
        long postId = insertPost(userId);
        jdbc.update("INSERT INTO post_images (post_id, position, storage_key, content_type, width, height) VALUES (?, 1, 'k1', 'image/jpeg', 1, 1)", postId);
        jdbc.update("INSERT INTO likes (post_id, user_id) VALUES (?, ?)", postId, userId);
        jdbc.update("INSERT INTO comments (post_id, user_id, body) VALUES (?, ?, 'こんにちは')", postId, userId);

        jdbc.update("DELETE FROM posts WHERE id = ?", postId);

        for (String table : List.of("post_images", "likes", "comments")) {
            assertThat(jdbc.queryForObject("SELECT count(*) FROM " + table + " WHERE post_id = ?", Integer.class, postId))
                    .as(table).isZero();
        }
    }
}
