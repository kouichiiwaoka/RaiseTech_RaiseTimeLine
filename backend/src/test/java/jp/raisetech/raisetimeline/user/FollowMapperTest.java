package jp.raisetech.raisetimeline.user;

import static org.assertj.core.api.Assertions.assertThat;

import jp.raisetech.raisetimeline.MapperTest;
import jp.raisetech.raisetimeline.TestRows;
import jp.raisetech.raisetimeline.user.FollowMapper.FollowState;
import jp.raisetech.raisetimeline.user.UserMapper.UserRow;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

@MapperTest
class FollowMapperTest {

    @Autowired
    FollowMapper follows;

    @Autowired
    TestRows rows;

    @Test
    void 初めてのフォローは1件を挿入し二重は0件で行は増えない() {
        long a = rows.user("aaa");
        long b = rows.user("bbb");

        assertThat(follows.insert(a, b)).isEqualTo(1);
        assertThat(follows.insert(a, b)).isZero();
        assertThat(rows.count("follows", "follower_id = ? AND followee_id = ?", a, b)).isEqualTo(1);
        assertThat(rows.count("follows", "follower_id = ?", b)).isZero();
    }

    @Test
    void 解除は指定した向きだけを消しフォローしていなければ0件() {
        long a = rows.user("aaa");
        long b = rows.user("bbb");
        rows.follow(a, b);
        rows.follow(b, a);

        assertThat(follows.delete(a, b)).isEqualTo(1);
        assertThat(follows.delete(a, b)).isZero();
        assertThat(rows.count("follows", "follower_id = ? AND followee_id = ?", b, a)).isEqualTo(1);
    }

    @Test
    void 状態は自分がフォローしているかと相手のフォロワーの数を返す() {
        long a = rows.user("aaa");
        long b = rows.user("bbb");
        long c = rows.user("ccc");
        rows.follow(a, b);
        rows.follow(c, b);

        assertThat(follows.state(a, b)).isEqualTo(new FollowState(true, 2L));
        assertThat(follows.state(b, a)).isEqualTo(new FollowState(false, 0L));
        // フォローされていても、自分からフォローしていなければfalse
        assertThat(follows.state(b, c)).isEqualTo(new FollowState(false, 0L));
        assertThat(follows.state(c, a)).isEqualTo(new FollowState(false, 0L));
    }

    @Test
    void フォロー中の一覧はフォローした新しい順でbeforeより前だけをlimitまで返す() {
        long target = rows.user("target");
        long viewer = rows.user("viewer");
        long a = rows.user("aaa");
        long b = rows.user("bbb");
        long toB = rows.follow(target, b);
        long toViewer = rows.follow(target, viewer);
        long toA = rows.follow(target, a);
        rows.follow(b, target);
        rows.follow(viewer, b);
        rows.follow(a, viewer);

        UserRow rowA = new UserRow(toA, "aaa", "表示aaa", "", false);
        UserRow rowViewer = new UserRow(toViewer, "viewer", "表示viewer", "", false);
        UserRow rowB = new UserRow(toB, "bbb", "表示bbb", "", true);
        assertThat(follows.findFollowing(target, viewer, null, 10)).containsExactly(rowA, rowViewer, rowB);
        assertThat(follows.findFollowing(target, viewer, null, 2)).containsExactly(rowA, rowViewer);
        assertThat(follows.findFollowing(target, viewer, toA, 10)).containsExactly(rowViewer, rowB);
    }

    @Test
    void フォロワーの一覧はフォローされた新しい順でbeforeより前だけをlimitまで返す() {
        long target = rows.user("target");
        long viewer = rows.user("viewer");
        long a = rows.user("aaa");
        long b = rows.user("bbb");
        long fromB = rows.follow(b, target);
        long fromViewer = rows.follow(viewer, target);
        long fromA = rows.follow(a, target);
        rows.follow(target, b);
        rows.follow(viewer, b);
        rows.follow(a, viewer);

        UserRow rowA = new UserRow(fromA, "aaa", "表示aaa", "", false);
        UserRow rowViewer = new UserRow(fromViewer, "viewer", "表示viewer", "", false);
        UserRow rowB = new UserRow(fromB, "bbb", "表示bbb", "", true);
        assertThat(follows.findFollowers(target, viewer, null, 10)).containsExactly(rowA, rowViewer, rowB);
        assertThat(follows.findFollowers(target, viewer, null, 2)).containsExactly(rowA, rowViewer);
        assertThat(follows.findFollowers(target, viewer, fromA, 10)).containsExactly(rowViewer, rowB);
    }
}
