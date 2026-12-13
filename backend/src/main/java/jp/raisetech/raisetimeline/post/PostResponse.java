package jp.raisetech.raisetimeline.post;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * 投稿の応答（docs/technical-architecture.md「APIの一覧」）。メールアドレスは含めない。
 * 画像、いいね・コメントの数は、それぞれのAPIを作るときに足す。
 */
public record PostResponse(long id, String body, OffsetDateTime createdAt, Author author) {

    public record Author(String handle, String displayName) {}

    /** 一覧。hasMoreは続きがあるか。 */
    public record Page(List<PostResponse> items, boolean hasMore) {}

    static PostResponse of(PostRow row) {
        return new PostResponse(row.id(), row.body(), row.createdAt(), new Author(row.handle(), row.displayName()));
    }
}
