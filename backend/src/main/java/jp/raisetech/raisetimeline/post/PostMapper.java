package jp.raisetech.raisetimeline.post;

import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/** postsの読み書き（MyBatis）。一覧はidの降順で、beforeより小さいidを取る。 */
@Mapper
public interface PostMapper {

    String COLUMNS = "p.id, p.user_id, p.body, p.created_at, u.handle, u.display_name";
    String FROM = " FROM posts p JOIN users u ON u.id = p.user_id";

    /** 投稿し、採番したidを返す。 */
    @Select("INSERT INTO posts (user_id, body) VALUES (#{userId}, #{body}) RETURNING id")
    // RETURNINGで採番を受け取るため@Selectで書く。書き込みなので、同じトランザクションの読み取りのキャッシュを捨てる
    @Options(flushCache = Options.FlushCachePolicy.TRUE)
    long insert(@Param("userId") long userId, @Param("body") String body);

    @Select("SELECT " + COLUMNS + FROM + " WHERE p.id = #{id}")
    PostRow findById(long id);

    /** 全員の投稿。limitは1ページの件数＋1（続きがあるかを知るため）。 */
    @Select("<script>SELECT " + COLUMNS + FROM
            + "<where><if test='before != null'>p.id &lt; #{before}</if></where>"
            + " ORDER BY p.id DESC LIMIT #{limit}</script>")
    List<PostRow> findAll(@Param("before") Long before, @Param("limit") int limit);

    /** 自分と、自分がフォロー中の人の投稿。 */
    @Select("<script>SELECT " + COLUMNS + FROM
            + " WHERE (p.user_id = #{userId}"
            + " OR p.user_id IN (SELECT followee_id FROM follows WHERE follower_id = #{userId}))"
            + "<if test='before != null'> AND p.id &lt; #{before}</if>"
            + " ORDER BY p.id DESC LIMIT #{limit}</script>")
    List<PostRow> findFollowing(@Param("userId") long userId, @Param("before") Long before, @Param("limit") int limit);

    /** 本人の投稿だけを消し、消した件数を返す。確かめてから消す間に隙間を作らないよう、1文で行う。 */
    @Delete("DELETE FROM posts WHERE id = #{id} AND user_id = #{userId}")
    int deleteOwn(@Param("id") long id, @Param("userId") long userId);

    @Select("SELECT EXISTS (SELECT 1 FROM posts WHERE id = #{id})")
    boolean exists(long id);
}
