package jp.raisetech.raisetimeline.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.OffsetDateTime;
import java.util.List;
import jp.raisetech.raisetimeline.MapperTest;
import jp.raisetech.raisetimeline.TestRows;
import jp.raisetech.raisetimeline.user.UserMapper.ProfileRow;
import jp.raisetech.raisetimeline.user.UserMapper.UserRow;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DuplicateKeyException;

@MapperTest
class UserMapperTest {

    @Autowired
    UserMapper users;

    @Autowired
    TestRows rows;

    static List<String> handles(List<UserRow> found) {
        return found.stream().map(UserRow::handle).toList();
    }

    @Test
    void 登録するとidでもメールアドレスでも同じ人が取れ自己紹介は空() {
        rows.user("other");
        long id = users.insert("taro@example.com", "hash", "taro_01", "太郎");

        User expected = new User(id, "taro@example.com", "hash", "taro_01", "太郎", "");
        assertThat(users.findById(id)).isEqualTo(expected);
        assertThat(users.findByEmail("taro@example.com")).isEqualTo(expected);
        assertThat(users.findById(id + 1000)).isNull();
        assertThat(users.findByEmail("nobody@example.com")).isNull();
    }

    // AuthServiceは例外の文言にある制約の名前で、409で返す項目を決める
    @Test
    void メールアドレスの重複はその制約の名前が入った例外になる() {
        rows.user("taro");
        assertThatThrownBy(() -> users.insert("taro@example.com", "x", "jiro", "次郎"))
                .isInstanceOf(DuplicateKeyException.class)
                .rootCause().hasMessageContaining("\"users_email_key\"");
    }

    @Test
    void ユーザーIDの重複はその制約の名前が入った例外になる() {
        rows.user("taro");
        assertThatThrownBy(() -> users.insert("jiro@example.com", "x", "taro", "次郎"))
                .isInstanceOf(DuplicateKeyException.class)
                .rootCause().hasMessageContaining("\"users_handle_key\"");
    }

    @Test
    void 登録済みかどうかとユーザーIDからのidを返す() {
        long id = rows.user("taro");

        assertThat(users.existsByEmail("taro@example.com")).isTrue();
        assertThat(users.existsByEmail("jiro@example.com")).isFalse();
        assertThat(users.existsByHandle("taro")).isTrue();
        assertThat(users.existsByHandle("tar")).isFalse();
        assertThat(users.findIdByHandle("taro")).isEqualTo(id);
        assertThat(users.findIdByHandle("jiro")).isNull();
    }

    // insertは<select>で書いているため、flushCacheが無いと、同じトランザクションの2回目の読み取りが古いままになる
    @Test
    void 登録の後に読み直すと登録済みになる() {
        assertThat(users.existsByHandle("taro")).isFalse();
        users.insert("taro@example.com", "x", "taro", "太郎");
        assertThat(users.existsByHandle("taro")).isTrue();
    }

    @Test
    void プロフィールは投稿とフォロー中とフォロワーの数を取り違えない() {
        long target = rows.user("target");
        long a = rows.user("aaa");
        long b = rows.user("bbb");
        long c = rows.user("ccc");
        rows.post(target);
        rows.post(a);
        rows.follow(target, a);
        rows.follow(target, b);
        rows.follow(a, target);
        rows.follow(c, target);
        rows.follow(rows.user("ddd"), target);

        OffsetDateTime createdAt = rows.one(OffsetDateTime.class, "SELECT created_at FROM users WHERE id = ?", target);
        ProfileRow byA = users.findProfile("target", a);
        assertThat(byA.createdAt()).isEqualTo(createdAt);
        assertThat(byA).isEqualTo(new ProfileRow(target, "target", "表示target", "", byA.createdAt(), 1L, 2L, 3L, true));
        // bは相手にフォローされているだけで、自分からはフォローしていない
        assertThat(users.findProfile("target", b).following()).isFalse();
        assertThat(users.findProfile("target", target).following()).isFalse();
        assertThat(users.findProfile("nobody", a)).isNull();
    }

    @Test
    void 表示名と自己紹介は指定した人だけ変わる() {
        long a = rows.user("aaa");
        long b = rows.user("bbb");

        assertThat(users.updateProfile(a, "新しい名前", "自己紹介")).isEqualTo(1);
        assertThat(users.findById(a)).isEqualTo(new User(a, "aaa@example.com", "x", "aaa", "新しい名前", "自己紹介"));
        assertThat(users.findById(b)).isEqualTo(new User(b, "bbb@example.com", "x", "bbb", "表示bbb", ""));
        assertThat(users.updateProfile(b + 1000, "誰か", "")).isZero();
    }

    @Test
    void 検索はユーザーIDの順でafterより後だけをlimitまで返す() {
        long me = rows.user("viewer");
        rows.user("abxc");
        rows.user("ab_c");
        rows.user("ab1c");
        rows.user("zabc"); // 途中に含むだけの人は出ない

        // 文字コードの順（数字、_、英小文字）
        assertThat(handles(users.search("ab%", null, me, 10))).containsExactly("ab1c", "ab_c", "abxc");
        assertThat(handles(users.search("ab%", null, me, 2))).containsExactly("ab1c", "ab_c");
        assertThat(handles(users.search("ab%", "ab1c", me, 10))).containsExactly("ab_c", "abxc");
        assertThat(users.search("ab%", "abxc", me, 10)).isEmpty();
        // エスケープした_は、任意の1文字ではなく文字そのもの
        assertThat(handles(users.search("ab\\_%", null, me, 10))).containsExactly("ab_c");
    }

    @Test
    void 検索は見る人がフォローしているかを付ける() {
        long me = rows.user("viewer");
        long followee = rows.user("ab1");
        long follower = rows.user("ab2");
        rows.follow(me, followee);
        rows.follow(follower, me);

        assertThat(users.search("ab%", null, me, 10)).containsExactly(
                new UserRow(null, "ab1", "表示ab1", "", true),
                new UserRow(null, "ab2", "表示ab2", "", false));
    }
}
