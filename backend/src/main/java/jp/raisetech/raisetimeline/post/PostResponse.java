package jp.raisetech.raisetimeline.post;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * 投稿の応答（docs/design/technical-architecture.md「投稿のAPI」）。メールアドレスは含めない。
 * likedは見る人がいいねしたか。imagesは並び順で、画像が無ければ空の配列。
 */
public record PostResponse(long id, String body, OffsetDateTime createdAt, Author author,
        long likeCount, boolean liked, long commentCount, List<Image> images) {

    public record Author(String handle, String displayName) {}

    /** 画像。本体は/api/images/{id}で取る。width・heightは向きを直した後の寸法。 */
    public record Image(long id, int width, int height) {}

    /** 一覧。hasMoreは続きがあるか。 */
    public record Page(List<PostResponse> items, boolean hasMore) {}

    static PostResponse of(PostRow row, List<Image> images) {
        return new PostResponse(row.id(), row.body(), row.createdAt(), new Author(row.handle(), row.displayName()),
                row.likeCount(), row.liked(), row.commentCount(), images);
    }
}
