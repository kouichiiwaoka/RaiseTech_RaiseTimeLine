package jp.raisetech.raisetimeline.like;

import jp.raisetech.raisetimeline.error.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** いいねの付け外し（docs/design/functional-specification.md F-09）。どちらも書き込み1文と、状態と数の取得1文で済ませる。 */
@Service
public class LikeService {

    private final LikeMapper likes;

    public LikeService(LikeMapper likes) {
        this.likes = likes;
    }

    /** 付ける。すでに付いていても200で今の状態を返す。 */
    @Transactional
    public LikeResponse like(long userId, long postId) {
        likes.insert(postId, userId);
        return state(userId, postId);
    }

    /** 外す。付いていなくても200で今の状態を返す。 */
    @Transactional
    public LikeResponse unlike(long userId, long postId) {
        likes.delete(postId, userId);
        return state(userId, postId);
    }

    private LikeResponse state(long userId, long postId) {
        LikeMapper.LikeState s = likes.state(postId, userId);
        if (!s.postExists()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "投稿が見つかりません");
        }
        return new LikeResponse(s.liked(), s.likeCount());
    }
}
