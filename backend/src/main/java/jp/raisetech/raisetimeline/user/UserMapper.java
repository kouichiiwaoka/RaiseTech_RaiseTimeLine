package jp.raisetech.raisetimeline.user;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/** usersの読み書き（MyBatis）。 */
@Mapper
public interface UserMapper {

    String COLUMNS = "id, email, password_hash, handle, display_name, bio";

    /** 登録し、採番したidを返す。メールアドレスかユーザーIDが重なるとDuplicateKeyExceptionになる。 */
    @Select("INSERT INTO users (email, password_hash, handle, display_name)"
            + " VALUES (#{email}, #{passwordHash}, #{handle}, #{displayName}) RETURNING id")
    // RETURNINGで採番を受け取るため@Selectで書く。書き込みなので、同じトランザクションの読み取りのキャッシュを捨てる
    @Options(flushCache = Options.FlushCachePolicy.TRUE)
    long insert(@Param("email") String email, @Param("passwordHash") String passwordHash,
            @Param("handle") String handle, @Param("displayName") String displayName);

    @Select("SELECT " + COLUMNS + " FROM users WHERE id = #{id}")
    User findById(long id);

    @Select("SELECT " + COLUMNS + " FROM users WHERE email = #{email}")
    User findByEmail(String email);

    @Select("SELECT EXISTS (SELECT 1 FROM users WHERE email = #{email})")
    boolean existsByEmail(String email);

    @Select("SELECT EXISTS (SELECT 1 FROM users WHERE handle = #{handle})")
    boolean existsByHandle(String handle);
}
