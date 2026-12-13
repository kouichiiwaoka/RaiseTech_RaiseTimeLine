package jp.raisetech.raisetimeline.user;

import java.time.OffsetDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/** usersの読み書き（MyBatis）。SQLは同じパッケージの階層のUserMapper.xmlにある。 */
@Mapper
public interface UserMapper {

    /** 登録し、採番したidを返す。メールアドレスかユーザーIDが重なるとDuplicateKeyExceptionになる。 */
    long insert(@Param("email") String email, @Param("passwordHash") String passwordHash,
            @Param("handle") String handle, @Param("displayName") String displayName);

    User findById(long id);

    User findByEmail(String email);

    boolean existsByEmail(String email);

    boolean existsByHandle(String handle);

    /** ユーザーIDからidを返す。いなければnull。 */
    Long findIdByHandle(String handle);

    /** プロフィールと投稿・フォロー中・フォロワーの数、見る人がフォローしているかを1文で返す。いなければnull。 */
    ProfileRow findProfile(@Param("handle") String handle, @Param("viewerId") long viewerId);

    int updateProfile(@Param("id") long id, @Param("displayName") String displayName, @Param("bio") String bio);

    /**
     * ユーザーIDがpatternに一致する人をユーザーIDの順に返す。patternはLIKEの形（記号はエスケープ済み）。
     * afterより大きいユーザーIDだけを取る。limitは1ページの件数＋1。
     */
    List<UserRow> search(@Param("pattern") String pattern, @Param("after") String after,
            @Param("viewerId") long viewerId, @Param("limit") int limit);

    /** プロフィールの1行。列の順はUserMapper.xmlのfindProfileに合わせる。 */
    record ProfileRow(Long id, String handle, String displayName, String bio, OffsetDateTime createdAt,
            Long postCount, Long followingCount, Long followerCount, Boolean following) {}

    /** 検索とフォローの一覧の1行。followIdは検索ではnull。 */
    record UserRow(Long followId, String handle, String displayName, String bio, Boolean following) {}
}
