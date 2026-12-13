package jp.raisetech.raisetimeline.comment;

import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * commentsの読み書き（MyBatis）。一覧はidの昇順で、afterより大きいidを取る。
 * コメントした人はJOINで一緒に取り、コメントごとにusersを問い合わせない（N+1を起こさない）。
 */
@Mapper
public interface CommentMapper {

    String COLUMNS = "c.id, c.post_id, c.user_id, c.body, c.created_at, u.handle, u.display_name";
    String FROM = " FROM comments c JOIN users u ON u.id = c.user_id";

    /**
     * コメントし、採番したidを返す。投稿が無いときは外部キー違反で500にならないよう挿入せず、nullを返す。
     * RETURNINGで採番を受け取るため@Selectで書き、同じトランザクションの読み取りのキャッシュを捨てる。
     */
    @Select("INSERT INTO comments (post_id, user_id, body) SELECT #{postId}, #{userId}, #{body}"
            + " WHERE EXISTS (SELECT 1 FROM posts WHERE id = #{postId}) RETURNING id")
    @Options(flushCache = Options.FlushCachePolicy.TRUE)
    Long insert(@Param("postId") long postId, @Param("userId") long userId, @Param("body") String body);

    @Select("SELECT " + COLUMNS + FROM + " WHERE c.id = #{id}")
    CommentRow findById(long id);

    /** 投稿のコメント。limitは1ページの件数＋1（続きがあるかを知るため）。索引(post_id, id)を使う。 */
    @Select("<script>SELECT " + COLUMNS + FROM + " WHERE c.post_id = #{postId}"
            + "<if test='after != null'> AND c.id &gt; #{after}</if>"
            + " ORDER BY c.id LIMIT #{limit}</script>")
    List<CommentRow> findByPost(@Param("postId") long postId, @Param("after") Long after, @Param("limit") int limit);

    /** 本人のコメントだけを消し、消した件数を返す。 */
    @Delete("DELETE FROM comments WHERE id = #{id} AND user_id = #{userId}")
    int deleteOwn(@Param("id") long id, @Param("userId") long userId);

    @Select("SELECT EXISTS (SELECT 1 FROM comments WHERE id = #{id})")
    boolean exists(long id);
}
