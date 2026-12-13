package jp.raisetech.raisetimeline.post;

import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * postsの読み書き（MyBatis）。SQLは同じパッケージの階層のPostMapper.xmlにある。一覧はidの降順で、beforeより小さいidを取る。
 *
 * <p>N+1を起こさないよう、投稿した人・いいねの数・見る人がいいねしたか・コメントの数を1文で返す。
 * 先に内側の問い合わせでpostsを表示する件数まで絞り、その行にだけ件数のサブクエリを付ける。
 * いいねとコメントを両方JOINしてGROUP BYすると行が掛け算になり数がずれるため、行ごとのサブクエリで数える。
 */
@Mapper
public interface PostMapper {

    /** 投稿し、採番したidを返す。 */
    long insert(@Param("userId") long userId, @Param("body") String body);

    PostRow findById(@Param("id") long id, @Param("viewerId") long viewerId);

    /** 全員の投稿。limitは1ページの件数＋1（続きがあるかを知るため）。 */
    List<PostRow> findAll(@Param("viewerId") long viewerId, @Param("before") Long before, @Param("limit") int limit);

    /** 自分と、自分がフォロー中の人の投稿。 */
    List<PostRow> findFollowing(@Param("viewerId") long viewerId, @Param("before") Long before, @Param("limit") int limit);

    /** userIdの人の投稿（プロフィール）。 */
    List<PostRow> findByUser(@Param("viewerId") long viewerId, @Param("userId") long userId,
            @Param("before") Long before, @Param("limit") int limit);

    /** 本人の投稿だけを消し、消した件数を返す。 */
    int deleteOwn(@Param("id") long id, @Param("userId") long userId);

    boolean exists(long id);
}
