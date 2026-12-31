package jp.raisetech.raisetimeline.comment;

import java.util.List;
import jp.raisetech.raisetimeline.error.ApiException;
import jp.raisetech.raisetimeline.post.PostMapper;
import jp.raisetech.raisetimeline.post.PostService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** コメントの一覧・作成・削除（docs/design/functional-specification.md F-08・F-10・F-11）。 */
@Service
public class CommentService {

    static final int PAGE_SIZE = 20;

    private final CommentMapper comments;
    private final PostMapper posts;

    public CommentService(CommentMapper comments, PostMapper posts) {
        this.comments = comments;
        this.posts = posts;
    }

    /** 古い順に20件。投稿が無ければ404。問い合わせは投稿の確認とコメントの取得の2回。 */
    @Transactional(readOnly = true)
    public CommentResponse.Page list(long postId, Long after) {
        if (!posts.exists(postId)) {
            throw postNotFound();
        }
        List<CommentRow> rows = comments.findByPost(postId, after, PAGE_SIZE + 1);
        boolean hasMore = rows.size() > PAGE_SIZE;
        List<CommentResponse> items = rows.stream().limit(PAGE_SIZE).map(CommentResponse::of).toList();
        return new CommentResponse.Page(items, hasMore);
    }

    /** 本文は投稿と同じ規則で確かめる。 */
    @Transactional
    public CommentResponse create(long userId, long postId, String rawBody) {
        String body = PostService.normalizeBody(rawBody);
        Long id = comments.insert(postId, userId, body);
        if (id == null) {
            throw postNotFound();
        }
        return CommentResponse.of(comments.findById(id));
    }

    /** 本人のコメントだけを消す。投稿した人でも、ほかの人のコメントは消せない。 */
    @Transactional
    public void delete(long userId, long id) {
        if (comments.deleteOwn(id, userId) == 1) {
            return;
        }
        if (comments.exists(id)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "ほかの人のコメントは削除できません");
        }
        throw new ApiException(HttpStatus.NOT_FOUND, "コメントが見つかりません");
    }

    private static ApiException postNotFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "投稿が見つかりません");
    }
}
