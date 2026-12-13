package jp.raisetech.raisetimeline.like;

/** いいねの付け外しの応答。likedは自分がいいねしているか。 */
public record LikeResponse(boolean liked, long likeCount) {}
