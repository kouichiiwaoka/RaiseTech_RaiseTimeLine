package jp.raisetech.raisetimeline.like;

import static org.assertj.core.api.Assertions.assertThat;

import jp.raisetech.raisetimeline.MapperTest;
import jp.raisetech.raisetimeline.TestRows;
import jp.raisetech.raisetimeline.like.LikeMapper.LikeState;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

@MapperTest
class LikeMapperTest {

    @Autowired
    LikeMapper likes;

    @Autowired
    TestRows rows;

    @Test
    void 初めてのいいねは1件を挿入し二重は0件で行は増えない() {
        long a = rows.user("aaa");
        long id = rows.post(a);

        assertThat(likes.insert(id, a)).isEqualTo(1);
        assertThat(likes.insert(id, a)).isZero();
        assertThat(rows.count("likes", "post_id = ? AND user_id = ?", id, a)).isEqualTo(1);
    }

    @Test
    void 無い投稿へのいいねは例外にせず0件() {
        long a = rows.user("aaa");
        long missing = rows.post(a) + 1000;

        assertThat(likes.insert(missing, a)).isZero();
        assertThat(rows.count("likes", "user_id = ?", a)).isZero();
    }

    @Test
    void 自分のその投稿へのいいねだけを外し付いていなければ0件() {
        long a = rows.user("aaa");
        long b = rows.user("bbb");
        long id = rows.post(a);
        long other = rows.post(a);
        rows.like(id, a);
        rows.like(id, b);
        rows.like(other, a);

        assertThat(likes.delete(id, a)).isEqualTo(1);
        assertThat(likes.delete(id, a)).isZero();
        assertThat(rows.count("likes", "post_id = ? AND user_id = ?", id, b)).isEqualTo(1);
        assertThat(rows.count("likes", "post_id = ? AND user_id = ?", other, a)).isEqualTo(1);
    }

    @Test
    void 状態は投稿の有無といいねの数と自分のいいねを返す() {
        long a = rows.user("aaa");
        long b = rows.user("bbb");
        long none = rows.post(a);
        long liked = rows.post(a);
        rows.like(liked, b);

        assertThat(likes.state(liked + 1000, a)).isEqualTo(new LikeState(false, 0L, false));
        assertThat(likes.state(none, a)).isEqualTo(new LikeState(true, 0L, false));
        assertThat(likes.state(liked, a)).isEqualTo(new LikeState(true, 1L, false));
        assertThat(likes.state(liked, b)).isEqualTo(new LikeState(true, 1L, true));
    }
}
