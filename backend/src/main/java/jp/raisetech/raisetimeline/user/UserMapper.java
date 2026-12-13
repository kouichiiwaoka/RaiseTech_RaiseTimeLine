package jp.raisetech.raisetimeline.user;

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
}
