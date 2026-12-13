package jp.raisetech.raisetimeline.like;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/** likesの読み書き（MyBatis）。SQLは同じパッケージの階層のLikeMapper.xmlにある。 */
@Mapper
public interface LikeMapper {

    /** いいねを付け、挿入した件数を返す。既にいいね済みか投稿が無い場合は挿入せず0を返す。 */
    int insert(@Param("postId") long postId, @Param("userId") long userId);

    int delete(@Param("postId") long postId, @Param("userId") long userId);

    /** 投稿があるか、いいねの数、自分がいいねしたかを1文で返す。 */
    LikeState state(@Param("postId") long postId, @Param("userId") long userId);

    record LikeState(Boolean postExists, Long likeCount, Boolean liked) {}
}
