package jp.raisetech.raisetimeline.like;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/** likesの読み書き（MyBatis）。 */
@Mapper
public interface LikeMapper {

    /**
     * いいねを付ける。同時に2回届いても行は1つになるよう、ON CONFLICT DO NOTHINGで重なりを無視する。
     * 投稿が無いときは外部キー違反で500にならないよう、投稿がある場合だけ挿入する。
     */
    @Insert("INSERT INTO likes (post_id, user_id) SELECT #{postId}, #{userId}"
            + " WHERE EXISTS (SELECT 1 FROM posts WHERE id = #{postId}) ON CONFLICT DO NOTHING")
    int insert(@Param("postId") long postId, @Param("userId") long userId);

    @Delete("DELETE FROM likes WHERE post_id = #{postId} AND user_id = #{userId}")
    int delete(@Param("postId") long postId, @Param("userId") long userId);

    /** 投稿があるか、いいねの数、自分がいいねしたかを1文で返す。 */
    @Select("SELECT EXISTS (SELECT 1 FROM posts WHERE id = #{postId}) AS post_exists,"
            + " (SELECT count(*) FROM likes WHERE post_id = #{postId}) AS like_count,"
            + " EXISTS (SELECT 1 FROM likes WHERE post_id = #{postId} AND user_id = #{userId}) AS liked")
    LikeState state(@Param("postId") long postId, @Param("userId") long userId);

    record LikeState(Boolean postExists, Long likeCount, Boolean liked) {}
}
