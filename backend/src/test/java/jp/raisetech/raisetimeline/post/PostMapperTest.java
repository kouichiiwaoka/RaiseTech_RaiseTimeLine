package jp.raisetech.raisetimeline.post;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.time.OffsetDateTime;
import java.util.List;
import javax.sql.DataSource;
import jp.raisetech.raisetimeline.MapperTest;
import jp.raisetech.raisetimeline.TestRows;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.testcontainers.postgresql.PostgreSQLContainer;

@MapperTest
class PostMapperTest {

    @Autowired
    PostMapper posts;

    @Autowired
    TestRows rows;

    static List<Long> ids(List<PostRow> found) {
        return found.stream().map(PostRow::id).toList();
    }

    // @MapperTestの設定はどのクラスも同じため、ここで代表して確かめる
    @Test
    void つなぐ先は使い捨てのコンテナで開発用のDBではない(@Autowired DataSource dataSource,
            @Autowired PostgreSQLContainer container) throws Exception {
        try (Connection c = dataSource.getConnection()) {
            assertThat(c.getMetaData().getURL()).isEqualTo(container.getJdbcUrl()).doesNotContain(":5433/");
        }
    }

    @Test
    void 投稿すると採番したidを返し投稿した人と一緒に取れる() {
        long a = rows.user("aaa");

        long id = posts.insert(a, "1行目\n2行目");

        OffsetDateTime createdAt = rows.one(OffsetDateTime.class, "SELECT created_at FROM posts WHERE id = ?", id);
        PostRow row = posts.findById(id, a);
        assertThat(row.createdAt()).isEqualTo(createdAt);
        assertThat(row).isEqualTo(
                new PostRow(id, a, "1行目\n2行目", row.createdAt(), "aaa", "表示aaa", 0L, false, 0L));
    }

    @Test
    void 無い投稿はnull() {
        long a = rows.user("aaa");
        assertThat(posts.findById(rows.post(a) + 1000, a)).isNull();
    }

    @Test
    void いいねとコメントの数は掛け算にならずlikedは見る人で変わる() {
        long a = rows.user("aaa");
        long b = rows.user("bbb");
        long c = rows.user("ccc");
        long id = rows.post(a);
        long other = rows.post(a);
        rows.like(id, a);
        rows.like(id, b);
        rows.like(other, c);
        rows.comment(id, a);
        rows.comment(id, a);
        rows.comment(id, b);

        PostRow byB = posts.findById(id, b);
        assertThat(byB.likeCount()).isEqualTo(2);
        assertThat(byB.commentCount()).isEqualTo(3);
        assertThat(byB.liked()).isTrue();
        // cがいいねしたのは別の投稿
        assertThat(posts.findById(id, c).liked()).isFalse();
    }

    @Test
    void 全員の一覧は新しい順でbeforeより前だけをlimitまで返す() {
        long a = rows.user("aaa");
        long b = rows.user("bbb");
        long p1 = rows.post(a);
        long p2 = rows.post(b);
        long p3 = rows.post(a);

        assertThat(ids(posts.findAll(a, null, 4))).isEqualTo(List.of(p3, p2, p1));
        assertThat(ids(posts.findAll(a, null, 3))).isEqualTo(List.of(p3, p2, p1));
        assertThat(ids(posts.findAll(a, null, 2))).isEqualTo(List.of(p3, p2));
        assertThat(ids(posts.findAll(a, p3, 10))).isEqualTo(List.of(p2, p1));
        assertThat(posts.findAll(a, p1, 10)).isEmpty();
    }

    @Test
    void フォロー中の一覧は自分とフォローしている人だけでbeforeは両方に効く() {
        long me = rows.user("me_");
        long followee = rows.user("followee");
        long follower = rows.user("follower");
        long stranger = rows.user("stranger");
        rows.follow(me, followee);
        rows.follow(follower, me);
        long mine1 = rows.post(me);
        long theirs1 = rows.post(followee);
        rows.post(follower);
        rows.post(stranger);
        long mine2 = rows.post(me);
        long theirs2 = rows.post(followee);

        assertThat(ids(posts.findFollowing(me, null, 10))).isEqualTo(List.of(theirs2, mine2, theirs1, mine1));
        assertThat(ids(posts.findFollowing(me, null, 3))).isEqualTo(List.of(theirs2, mine2, theirs1));
        assertThat(ids(posts.findFollowing(me, mine2, 10))).isEqualTo(List.of(theirs1, mine1));
    }

    @Test
    void その人の一覧は本人の投稿だけを新しい順に返す() {
        long viewer = rows.user("viewer");
        long a = rows.user("aaa");
        long p1 = rows.post(a);
        rows.post(viewer);
        long p2 = rows.post(a);
        long p3 = rows.post(a);

        assertThat(ids(posts.findByUser(viewer, a, null, 10))).isEqualTo(List.of(p3, p2, p1));
        assertThat(ids(posts.findByUser(viewer, a, null, 2))).isEqualTo(List.of(p3, p2));
        assertThat(ids(posts.findByUser(viewer, a, p3, 10))).isEqualTo(List.of(p2, p1));
    }

    @Test
    void 本人の投稿だけを消し件数を返す() {
        long a = rows.user("aaa");
        long b = rows.user("bbb");
        long id = rows.post(a);
        long kept = rows.post(a);

        assertThat(posts.deleteOwn(id, b)).isZero();
        assertThat(posts.exists(id)).isTrue();
        assertThat(posts.deleteOwn(id, a)).isEqualTo(1);
        assertThat(posts.exists(id)).isFalse();
        assertThat(posts.deleteOwn(id, a)).isZero();
        assertThat(posts.exists(kept)).isTrue();
    }

    @Test
    void 本文は絵文字でも280文字まで保存できる() {
        long a = rows.user("aaa");
        String body = "😀".repeat(280);
        assertThat(posts.findById(posts.insert(a, body), a).body()).isEqualTo(body);
    }

    @Test
    void 本文が281文字だとDBが拒否する() {
        long a = rows.user("aaa");
        assertThatThrownBy(() -> posts.insert(a, "あ".repeat(281))).isInstanceOf(DataIntegrityViolationException.class);
    }

    // insertは<select>で書いているため、flushCacheが無いと、同じトランザクションの2回目の読み取りが古いままになる
    @Test
    void 投稿の後に同じ一覧を読み直すと新しい投稿が入る() {
        long a = rows.user("aaa");
        assertThat(posts.findAll(a, null, 10)).isEmpty();
        long id = posts.insert(a, "後から");
        assertThat(ids(posts.findAll(a, null, 10))).isEqualTo(List.of(id));
    }
}
