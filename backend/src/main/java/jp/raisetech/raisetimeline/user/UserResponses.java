package jp.raisetech.raisetimeline.user;

import java.time.OffsetDateTime;
import java.util.List;

/** ユーザーのAPIの応答（docs/design/technical-architecture.md「ユーザーのAPI」）。どれもメールアドレスを含めない。 */
public final class UserResponses {

    private UserResponses() {}

    /** プロフィール。followingは見る人がフォローしているか（自分自身ならfalse）。 */
    public record Profile(String handle, String displayName, String bio, OffsetDateTime createdAt,
            long postCount, long followingCount, long followerCount, boolean following) {

        static Profile of(UserMapper.ProfileRow r) {
            return new Profile(r.handle(), r.displayName(), r.bio(), r.createdAt(),
                    r.postCount(), r.followingCount(), r.followerCount(), r.following());
        }
    }

    /** 検索の結果の1人。 */
    public record Summary(String handle, String displayName, String bio, boolean following) {}

    /** フォローの一覧の1人。followIdは続きを取るときのbeforeに渡す。 */
    public record FollowEntry(long followId, String handle, String displayName, String bio, boolean following) {}

    /** 一覧。hasMoreは続きがあるか。 */
    public record Page<T>(List<T> items, boolean hasMore) {}

    /** フォローの付け外しの応答。followerCountは相手のフォロワーの数。 */
    public record Follow(boolean following, long followerCount) {}
}
