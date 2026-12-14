package jp.raisetech.raisetimeline.like;

import io.swagger.v3.oas.annotations.media.Schema;

/** いいねの付け外しの応答。likedは自分がいいねしているか。 */
@Schema(description = "いいねの付け外しの結果")
public record LikeResponse(
        @Schema(description = "自分がいいねしているか", example = "true") boolean liked,
        @Schema(description = "投稿のいいねの数", example = "3") long likeCount) {}
