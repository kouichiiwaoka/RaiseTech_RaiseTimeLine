package jp.raisetech.raisetimeline.post;

import java.time.OffsetDateTime;

/** postsの1行と、投稿した人の表示名・ユーザーID。列の順はPostMapper.COLUMNSに合わせる。 */
public record PostRow(Long id, Long userId, String body, OffsetDateTime createdAt, String handle, String displayName) {}
