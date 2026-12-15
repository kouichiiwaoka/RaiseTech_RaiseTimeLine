package jp.raisetech.raisetimeline.comment;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.OffsetDateTime;
import java.util.List;
import jp.raisetech.raisetimeline.MapperTest;
import jp.raisetech.raisetimeline.TestRows;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

@MapperTest
class CommentMapperTest {

    @Autowired
    CommentMapper comments;

    @Autowired
    TestRows rows;

    static List<Long> ids(List<CommentRow> found) {
        return found.stream().map(CommentRow::id).toList();
    }

    @Test
    void コメントすると採番したidを返し書いた人と一緒に取れる() {
        long author = rows.user("author");
        long b = rows.user("bbb");
        long postId = rows.post(author);

        Long id = comments.insert(postId, b, "こんにちは");

        OffsetDateTime createdAt = rows.one(OffsetDateTime.class, "SELECT created_at FROM comments WHERE id = ?", id);
        CommentRow row = comments.findById(id);
        assertThat(row.createdAt()).isEqualTo(createdAt);
        assertThat(row).isEqualTo(new CommentRow(id, postId, b, "こんにちは", row.createdAt(), "bbb", "表示bbb"));
        assertThat(comments.findById(id + 1000)).isNull();
    }

    @Test
    void 無い投稿へのコメントはnullを返し行を作らない() {
        long a = rows.user("aaa");
        long missing = rows.post(a) + 1000;

        assertThat(comments.insert(missing, a, "届かない")).isNull();
        assertThat(rows.count("comments", "user_id = ?", a)).isZero();
    }

    @Test
    void 一覧はその投稿のコメントを古い順にafterより後だけlimitまで返す() {
        long a = rows.user("aaa");
        long postId = rows.post(a);
        long other = rows.post(a);
        long c1 = rows.comment(postId, a);
        rows.comment(other, a);
        long c2 = rows.comment(postId, a);
        long c3 = rows.comment(postId, a);

        assertThat(ids(comments.findByPost(postId, null, 10))).isEqualTo(List.of(c1, c2, c3));
        assertThat(ids(comments.findByPost(postId, null, 2))).isEqualTo(List.of(c1, c2));
        assertThat(ids(comments.findByPost(postId, c1, 10))).isEqualTo(List.of(c2, c3));
        assertThat(comments.findByPost(postId, c3, 10)).isEmpty();
    }

    @Test
    void 本人のコメントだけを消し件数を返す() {
        long author = rows.user("author");
        long b = rows.user("bbb");
        long postId = rows.post(author);
        long id = rows.comment(postId, b);
        long kept = rows.comment(postId, b);

        // 投稿した人でも、ほかの人のコメントは消せない
        assertThat(comments.deleteOwn(id, author)).isZero();
        assertThat(comments.exists(id)).isTrue();
        assertThat(comments.deleteOwn(id, b)).isEqualTo(1);
        assertThat(comments.exists(id)).isFalse();
        assertThat(comments.deleteOwn(id, b)).isZero();
        assertThat(comments.exists(kept)).isTrue();
    }

    // insertは<select>で書いているため、flushCacheが無いと、同じトランザクションの2回目の読み取りが古いままになる
    @Test
    void コメントの後に同じ一覧を読み直すと新しいコメントが入る() {
        long a = rows.user("aaa");
        long postId = rows.post(a);
        assertThat(comments.findByPost(postId, null, 10)).isEmpty();
        Long id = comments.insert(postId, a, "後から");
        assertThat(ids(comments.findByPost(postId, null, 10))).isEqualTo(List.of(id));
    }
}
