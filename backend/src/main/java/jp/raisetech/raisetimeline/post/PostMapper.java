package jp.raisetech.raisetimeline.post;

import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * postsの読み書き（MyBatis）。一覧はidの降順で、beforeより小さいidを取る。
 *
 * <p>N+1を起こさないよう、投稿した人・いいねの数・見る人がいいねしたか・コメントの数を1文で返す。
 * 先に内側の問い合わせでpostsを表示する件数まで絞り、その行にだけ件数のサブクエリを付ける。
 * いいねとコメントを両方JOINしてGROUP BYすると行が掛け算になり数がずれるため、行ごとのサブクエリで数える。
 */
@Mapper
public interface PostMapper {

    /** 絞った投稿（別名p）に、投稿した人と件数を付ける。viewerIdは見る人のID。列の順はPostRowに合わせる。 */
    String SELECT_FROM = "SELECT p.id, p.user_id, p.body, p.created_at, u.handle, u.display_name,"
            + " (SELECT count(*) FROM likes l WHERE l.post_id = p.id) AS like_count,"
            + " EXISTS (SELECT 1 FROM likes l WHERE l.post_id = p.id AND l.user_id = #{viewerId}) AS liked,"
            + " (SELECT count(*) FROM comments c WHERE c.post_id = p.id) AS comment_count"
            + " FROM (";
    String JOIN_USERS = ") p JOIN users u ON u.id = p.user_id";

    /** 投稿し、採番したidを返す。 */
    @Select("INSERT INTO posts (user_id, body) VALUES (#{userId}, #{body}) RETURNING id")
    // RETURNINGで採番を受け取るため@Selectで書く。書き込みなので、同じトランザクションの読み取りのキャッシュを捨てる
    @Options(flushCache = Options.FlushCachePolicy.TRUE)
    long insert(@Param("userId") long userId, @Param("body") String body);

    @Select(SELECT_FROM + "SELECT * FROM posts WHERE id = #{id}" + JOIN_USERS)
    PostRow findById(@Param("id") long id, @Param("viewerId") long viewerId);

    /** 全員の投稿。limitは1ページの件数＋1（続きがあるかを知るため）。 */
    @Select("<script>" + SELECT_FROM + "SELECT * FROM posts"
            + "<where><if test='before != null'>id &lt; #{before}</if></where>"
            + " ORDER BY id DESC LIMIT #{limit}" + JOIN_USERS + " ORDER BY p.id DESC</script>")
    List<PostRow> findAll(@Param("viewerId") long viewerId, @Param("before") Long before, @Param("limit") int limit);

    /** 自分と、自分がフォロー中の人の投稿。 */
    @Select("<script>" + SELECT_FROM + "SELECT * FROM posts"
            + " WHERE (user_id = #{viewerId}"
            + " OR user_id IN (SELECT followee_id FROM follows WHERE follower_id = #{viewerId}))"
            + "<if test='before != null'> AND id &lt; #{before}</if>"
            + " ORDER BY id DESC LIMIT #{limit}" + JOIN_USERS + " ORDER BY p.id DESC</script>")
    List<PostRow> findFollowing(@Param("viewerId") long viewerId, @Param("before") Long before, @Param("limit") int limit);

    /** 本人の投稿だけを消し、消した件数を返す。確かめてから消す間に隙間を作らないよう、1文で行う。 */
    @Delete("DELETE FROM posts WHERE id = #{id} AND user_id = #{userId}")
    int deleteOwn(@Param("id") long id, @Param("userId") long userId);

    @Select("SELECT EXISTS (SELECT 1 FROM posts WHERE id = #{id})")
    boolean exists(long id);
}
