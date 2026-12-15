package jp.raisetech.raisetimeline.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.stream.LongStream;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.error.ErrorResponse;
import jp.raisetech.raisetimeline.post.PostResponse;
import jp.raisetech.raisetimeline.post.PostService;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.InOrder;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

/** プロフィール・検索・フォローのサービスの単体テスト（SpringとDBを使わない）。 */
@ExtendWith(MockitoExtension.class)
class UserServiceTest {

    static final long ME = 11;
    static final long OTHER = 22;
    static final OffsetDateTime AT = OffsetDateTime.parse("2026-01-02T03:04:05Z");

    @Mock
    UserMapper users;
    @Mock
    FollowMapper follows;
    @Mock
    PostService posts;
    @InjectMocks
    UserService service;

    static UserMapper.ProfileRow profileRow(long id, String handle) {
        return new UserMapper.ProfileRow(id, handle, "花子", "自己紹介", AT, 3L, 4L, 5L, true);
    }

    static List<UserMapper.UserRow> rows(int count) {
        return LongStream.range(0, count)
                .mapToObj(i -> new UserMapper.UserRow(900 - i, "u" + i, "名前" + i, "紹介" + i, i == 1)).toList();
    }

    static void assertNotFound(ThrowingCallable call) {
        assertThatThrownBy(call).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(e.getStatus().value()).isEqualTo(404)).hasMessage("ユーザーが見つかりません");
    }

    static void assertFieldError(ThrowingCallable call, String field, String message) {
        assertThatThrownBy(call).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(e.getStatus().value()).isEqualTo(400);
            assertThat(e.getErrors()).containsExactly(new ErrorResponse.FieldError(field, message));
        });
    }

    // --- プロフィール（U-1〜U-3） ---

    @Test
    void プロフィールの各項目を返す() {
        when(users.findProfile("hanako", ME)).thenReturn(profileRow(OTHER, "hanako"));

        assertThat(service.profile(ME, "hanako"))
                .isEqualTo(new UserResponses.Profile("hanako", "花子", "自己紹介", AT, 3, 4, 5, true));
    }

    @Test
    void いない人のプロフィールと投稿とフォローの一覧は404() {
        // モックはLongに既定で0を返すため、いないことを表すnullを明示する
        when(users.findIdByHandle("nobody")).thenReturn(null);

        assertNotFound(() -> service.profile(ME, "nobody"));
        assertNotFound(() -> service.posts(ME, "nobody", null));
        assertNotFound(() -> service.following(ME, "nobody", null));
        assertNotFound(() -> service.followers(ME, "nobody", null));
        verifyNoInteractions(posts, follows);
    }

    @Test
    void その人の投稿は見る人と相手と続きの位置を渡して取る() {
        PostResponse.Page page = new PostResponse.Page(List.of(), true);
        when(users.findIdByHandle("hanako")).thenReturn(OTHER);
        when(posts.listByUser(ME, OTHER, 500L)).thenReturn(page);

        assertThat(service.posts(ME, "hanako", 500L)).isSameAs(page);
    }

    @Test
    void 自分の表示名と自己紹介を変えてから自分のプロフィールを返す() {
        when(users.findById(ME)).thenReturn(new User(ME, "me@example.com", "hash", "taro", "新しい名前", "新しい紹介"));
        when(users.findProfile("taro", ME)).thenReturn(profileRow(ME, "taro"));

        UserResponses.Profile res = service.update(ME, new UpdateProfileRequest("新しい名前", "新しい紹介"));

        assertThat(res.handle()).isEqualTo("taro");
        InOrder order = inOrder(users);
        order.verify(users).updateProfile(ME, "新しい名前", "新しい紹介");
        order.verify(users).findProfile("taro", ME);
    }

    // --- 検索（U-4・U-5） ---

    @ParameterizedTest
    @CsvSource(ignoreLeadingAndTrailingWhitespace = false, value = {
            "hana,hana%", "  @Hana ,hana%", "a,a%", "a_,a\\_%",
            "abcdefghijklmno,abcdefghijklmno%", "@abcdefghijklmno,abcdefghijklmno%"})
    void 検索の文字は空白と先頭のアットを除いて小文字にし記号をエスケープする(String input, String pattern) {
        service.search(ME, input, null);
        verify(users).search(pattern, null, ME, 21);
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "  ", "@", "@@ab", "a-b", "あ", "ａ", "a%", "\\", "abcdefghijklmnop"})
    void 検索の文字がルールに合わなければ400で探さない(String input) {
        assertFieldError(() -> service.search(ME, input, null), "handlePrefix",
                "ユーザーIDは半角の英字・数字・_で1文字以上15文字までです");
        verifyNoInteractions(users);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "A-B", "Abc", "abcdefghijklmnop"})
    void 検索の続きの位置がユーザーIDの形でなければ400で探さない(String after) {
        assertFieldError(() -> service.search(ME, "hana", after), "after", "afterはユーザーIDで指定してください");
        verifyNoInteractions(users);
    }

    @ParameterizedTest
    @CsvSource({"0,0,false", "20,20,false", "21,20,true"})
    void 検索は20人まで返し21人目がいれば続きありにする(int found, int returned, boolean hasMore) {
        when(users.search("u%", "abcdefghijklmno", ME, 21)).thenReturn(rows(found));

        assertThat(service.search(ME, "u", "abcdefghijklmno")).isEqualTo(new UserResponses.Page<>(
                rows(returned).stream().map(r -> new UserResponses.Summary(r.handle(), r.displayName(), r.bio(),
                        r.following())).toList(), hasMore));
    }

    // --- フォロー（U-6・U-7） ---

    @Test
    void フォローした後に読んだ状態と相手のフォロワーの数を返す() {
        when(users.findIdByHandle("hanako")).thenReturn(OTHER);
        when(follows.state(ME, OTHER)).thenReturn(new FollowMapper.FollowState(true, 8L));

        assertThat(service.follow(ME, "hanako")).isEqualTo(new UserResponses.Follow(true, 8));

        InOrder order = inOrder(follows);
        order.verify(follows).insert(ME, OTHER);
        order.verify(follows).state(ME, OTHER);
        order.verifyNoMoreInteractions();
    }

    @Test
    void 解除した後に読んだ状態と相手のフォロワーの数を返す() {
        when(users.findIdByHandle("hanako")).thenReturn(OTHER);
        when(follows.state(ME, OTHER)).thenReturn(new FollowMapper.FollowState(false, 7L));

        assertThat(service.unfollow(ME, "hanako")).isEqualTo(new UserResponses.Follow(false, 7));

        InOrder order = inOrder(follows);
        order.verify(follows).delete(ME, OTHER);
        order.verify(follows).state(ME, OTHER);
        order.verifyNoMoreInteractions();
    }

    @Test
    void 自分へのフォローと解除は400で何も書かない() {
        when(users.findIdByHandle("taro")).thenReturn(ME);

        for (ThrowingCallable call : List.<ThrowingCallable>of(
                () -> service.follow(ME, "taro"), () -> service.unfollow(ME, "taro"))) {
            assertThatThrownBy(call).isInstanceOfSatisfying(ApiException.class,
                    e -> assertThat(e.getStatus().value()).isEqualTo(400)).hasMessage("自分はフォローできません");
        }
        verifyNoInteractions(follows);
    }

    @Test
    void いない人へのフォローと解除は404で何も書かない() {
        when(users.findIdByHandle("nobody")).thenReturn(null);

        assertNotFound(() -> service.follow(ME, "nobody"));
        assertNotFound(() -> service.unfollow(ME, "nobody"));
        verifyNoInteractions(follows);
    }

    // モックは引数が違う呼び出しに空の一覧を返すため、フォロー中とフォロワーや、見る人と相手を取り違えると失敗する
    @ParameterizedTest
    @CsvSource({"true,0,0,false", "true,20,20,false", "true,21,20,true",
            "false,0,0,false", "false,20,20,false", "false,21,20,true"})
    void フォローの一覧は20人まで返し21人目がいれば続きありにする(boolean following, int found, int returned,
            boolean hasMore) {
        when(users.findIdByHandle("hanako")).thenReturn(OTHER);
        when(following ? follows.findFollowing(OTHER, ME, 1000L, 21) : follows.findFollowers(OTHER, ME, 1000L, 21))
                .thenReturn(rows(found));

        UserResponses.Page<UserResponses.FollowEntry> page = following
                ? service.following(ME, "hanako", 1000L) : service.followers(ME, "hanako", 1000L);

        assertThat(page).isEqualTo(new UserResponses.Page<>(
                rows(returned).stream().map(r -> new UserResponses.FollowEntry(r.followId(), r.handle(),
                        r.displayName(), r.bio(), r.following())).toList(), hasMore));
    }
}
