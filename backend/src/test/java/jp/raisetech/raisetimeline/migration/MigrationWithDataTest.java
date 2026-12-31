package jp.raisetech.raisetimeline.migration;

import static org.assertj.core.api.Assertions.assertThat;

import javax.sql.DataSource;
import jp.raisetech.raisetimeline.TestcontainersConfiguration;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

/** データの入ったDBに、後のマイグレーションを当てても失敗せず、行が残るかを確かめる。ほかのテストの表に触れないよう、別のスキーマで行う。 */
@SpringBootTest
@Import(TestcontainersConfiguration.class)
class MigrationWithDataTest {

    private static final String SCHEMA = "migration_with_data";

    @Autowired
    DataSource dataSource;

    @Autowired
    JdbcTemplate jdbc;

    Flyway flyway(String target) {
        return Flyway.configure().dataSource(dataSource).schemas(SCHEMA).target(target).load();
    }

    @Test
    void 最初の版の表にデータがあっても最新まで進み行が残る() {
        flyway("1").migrate();
        String s = SCHEMA + ".";
        jdbc.update("INSERT INTO " + s + "users (email, password_hash, handle, display_name) VALUES"
                + " ('a@example.com', 'x', 'aaa', '花子'), ('b@example.com', 'x', 'bbb', '太郎')");
        jdbc.update("INSERT INTO " + s + "posts (user_id, body) SELECT id, '残る投稿' FROM " + s + "users WHERE handle = 'aaa'");
        jdbc.update("INSERT INTO " + s + "comments (post_id, user_id, body) SELECT p.id, p.user_id, '残るコメント' FROM " + s + "posts p");
        jdbc.update("INSERT INTO " + s + "likes (post_id, user_id) SELECT p.id, p.user_id FROM " + s + "posts p");
        jdbc.update("INSERT INTO " + s + "post_images (post_id, position, storage_key, content_type, width, height)"
                + " SELECT id, 1, 'k1', 'image/png', 1, 1 FROM " + s + "posts");
        jdbc.update("INSERT INTO " + s + "follows (follower_id, followee_id) SELECT a.id, b.id FROM " + s + "users a, " + s
                + "users b WHERE a.handle = 'aaa' AND b.handle = 'bbb'");

        Flyway latest = flyway("latest");
        latest.migrate();

        assertThat(latest.info().pending()).isEmpty();
        assertThat(jdbc.queryForList("SELECT display_name FROM " + s + "users ORDER BY handle", String.class))
                .containsExactly("花子", "太郎");
        assertThat(jdbc.queryForObject("SELECT body FROM " + s + "posts", String.class)).isEqualTo("残る投稿");
        assertThat(jdbc.queryForObject("SELECT body FROM " + s + "comments", String.class)).isEqualTo("残るコメント");
        for (String table : new String[] {"likes", "post_images", "follows"}) {
            assertThat(jdbc.queryForObject("SELECT count(*) FROM " + s + table, Integer.class)).as(table).isEqualTo(1);
        }
    }
}
