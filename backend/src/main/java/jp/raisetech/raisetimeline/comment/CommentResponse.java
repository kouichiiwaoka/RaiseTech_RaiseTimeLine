package jp.raisetech.raisetimeline.comment;

import java.time.OffsetDateTime;
import java.util.List;
import jp.raisetech.raisetimeline.post.PostResponse.Author;

/** コメントの応答。メールアドレスは含めない。authorは投稿と同じ形。 */
public record CommentResponse(long id, String body, OffsetDateTime createdAt, Author author) {

    /** 一覧。hasMoreは続きがあるか。 */
    public record Page(List<CommentResponse> items, boolean hasMore) {}

    /** コメントするときの本文。 */
    public record Request(String body) {}

    static CommentResponse of(CommentRow row) {
        return new CommentResponse(row.id(), row.body(), row.createdAt(), new Author(row.handle(), row.displayName()));
    }
}
