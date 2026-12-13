package jp.raisetech.raisetimeline.user;

import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/** followsの読み書き（MyBatis）。SQLは同じパッケージの階層のFollowMapper.xmlにある。 */
@Mapper
public interface FollowMapper {

    /** フォローし、挿入した件数を返す。既にフォロー中なら挿入せず0を返す。 */
    int insert(@Param("followerId") long followerId, @Param("followeeId") long followeeId);

    int delete(@Param("followerId") long followerId, @Param("followeeId") long followeeId);

    /** フォローしているかと、相手のフォロワーの数を1文で返す。 */
    FollowState state(@Param("followerId") long followerId, @Param("followeeId") long followeeId);

    /** userIdがフォロー中の人。follows.idの降順で、beforeより小さいものを取る。 */
    List<UserMapper.UserRow> findFollowing(@Param("userId") long userId, @Param("viewerId") long viewerId,
            @Param("before") Long before, @Param("limit") int limit);

    /** userIdのフォロワー。並び方はfindFollowingと同じ。 */
    List<UserMapper.UserRow> findFollowers(@Param("userId") long userId, @Param("viewerId") long viewerId,
            @Param("before") Long before, @Param("limit") int limit);

    record FollowState(Boolean following, Long followerCount) {}
}
