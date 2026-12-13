package jp.raisetech.raisetimeline.comment;

import java.time.OffsetDateTime;

/** commentsの1行と、コメントした人の表示名・ユーザーID。列の順はCommentMapper.xmlのselectFromに合わせる。 */
public record CommentRow(Long id, Long postId, Long userId, String body, OffsetDateTime createdAt, String handle,
        String displayName) {}
