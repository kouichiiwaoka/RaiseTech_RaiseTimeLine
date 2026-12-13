package jp.raisetech.raisetimeline.post;

import java.time.OffsetDateTime;

/**
 * postsの1行と、投稿した人の表示名・ユーザーID、いいねの数、見る人がいいねしたか、コメントの数。
 * 列の順はPostMapper.xmlのselectFromに合わせる。
 */
public record PostRow(Long id, Long userId, String body, OffsetDateTime createdAt, String handle, String displayName,
        Long likeCount, Boolean liked, Long commentCount) {}
