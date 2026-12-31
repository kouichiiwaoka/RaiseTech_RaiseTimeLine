package jp.raisetech.raisetimeline.user;

import java.util.List;
import java.util.Locale;
import java.util.function.Function;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.error.ErrorResponse;
import jp.raisetech.raisetimeline.post.PostResponse;
import jp.raisetech.raisetimeline.post.PostService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** プロフィール・ユーザー検索・フォロー（docs/design/functional-specification.md F-13〜F-17）。 */
@Service
public class UserService {

    static final int PAGE_SIZE = 20;
    private static final java.util.regex.Pattern HANDLE_PREFIX = java.util.regex.Pattern.compile("[a-z0-9_]{1,15}");

    private final UserMapper users;
    private final FollowMapper follows;
    private final PostService posts;

    public UserService(UserMapper users, FollowMapper follows, PostService posts) {
        this.users = users;
        this.follows = follows;
        this.posts = posts;
    }

    public UserResponses.Profile profile(long viewerId, String handle) {
        UserMapper.ProfileRow row = users.findProfile(handle, viewerId);
        if (row == null) {
            throw notFound();
        }
        return UserResponses.Profile.of(row);
    }

    public PostResponse.Page posts(long viewerId, String handle, Long before) {
        return posts.listByUser(viewerId, idOf(handle), before);
    }

    /** 自分の表示名と自己紹介を変え、変えた後のプロフィールを返す。投稿・コメントの表示名はusersをJOINして取るため、そちらにも反映される。 */
    @Transactional
    public UserResponses.Profile update(long userId, UpdateProfileRequest req) {
        users.updateProfile(userId, req.displayName(), req.bio());
        User me = users.findById(userId);
        return profile(userId, me.handle());
    }

    /**
     * ユーザーIDの先頭で探す。前後の空白と先頭の@を1つ取り除き、英大文字を小文字に直す。
     * 入力は英数字と_に限るが、LIKEの記号（\・%・_）はすべてエスケープして文字そのものとして探す。
     */
    public UserResponses.Page<UserResponses.Summary> search(long viewerId, String handlePrefix, String after) {
        String prefix = handlePrefix == null ? "" : handlePrefix.strip();
        if (prefix.startsWith("@")) {
            prefix = prefix.substring(1);
        }
        prefix = prefix.toLowerCase(Locale.ROOT);
        if (!HANDLE_PREFIX.matcher(prefix).matches()) {
            throw invalid("handlePrefix", "ユーザーIDは半角の英字・数字・_で1文字以上15文字までです");
        }
        if (after != null && !HANDLE_PREFIX.matcher(after).matches()) {
            throw invalid("after", "afterはユーザーIDで指定してください");
        }
        String pattern = prefix.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
        List<UserMapper.UserRow> rows = users.search(pattern, after, viewerId, PAGE_SIZE + 1);
        return page(rows, r -> new UserResponses.Summary(r.handle(), r.displayName(), r.bio(), r.following()));
    }

    /** フォローする。既にフォロー中でも200で今の状態を返す。数はINSERTの後に同じトランザクションで数える。 */
    @Transactional
    public UserResponses.Follow follow(long userId, String handle) {
        long target = targetOf(userId, handle);
        follows.insert(userId, target);
        return state(userId, target);
    }

    /** 解除する。フォローしていなくても200で今の状態を返す。 */
    @Transactional
    public UserResponses.Follow unfollow(long userId, String handle) {
        long target = targetOf(userId, handle);
        follows.delete(userId, target);
        return state(userId, target);
    }

    public UserResponses.Page<UserResponses.FollowEntry> following(long viewerId, String handle, Long before) {
        return page(follows.findFollowing(idOf(handle), viewerId, before, PAGE_SIZE + 1), UserService::entry);
    }

    public UserResponses.Page<UserResponses.FollowEntry> followers(long viewerId, String handle, Long before) {
        return page(follows.findFollowers(idOf(handle), viewerId, before, PAGE_SIZE + 1), UserService::entry);
    }

    private static UserResponses.FollowEntry entry(UserMapper.UserRow r) {
        return new UserResponses.FollowEntry(r.followId(), r.handle(), r.displayName(), r.bio(), r.following());
    }

    private static <T> UserResponses.Page<T> page(List<UserMapper.UserRow> rows, Function<UserMapper.UserRow, T> map) {
        return new UserResponses.Page<>(rows.stream().limit(PAGE_SIZE).map(map).toList(), rows.size() > PAGE_SIZE);
    }

    private UserResponses.Follow state(long userId, long target) {
        FollowMapper.FollowState s = follows.state(userId, target);
        return new UserResponses.Follow(s.following(), s.followerCount());
    }

    /** フォローの相手。いなければ404、自分なら付けるのも外すのも400にする（自分はフォローできない）。 */
    private long targetOf(long userId, String handle) {
        long target = idOf(handle);
        if (target == userId) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "自分はフォローできません");
        }
        return target;
    }

    private long idOf(String handle) {
        Long id = users.findIdByHandle(handle);
        if (id == null) {
            throw notFound();
        }
        return id;
    }

    private static ApiException invalid(String field, String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "入力内容を確かめてください",
                List.of(new ErrorResponse.FieldError(field, message)));
    }

    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "ユーザーが見つかりません");
    }
}
