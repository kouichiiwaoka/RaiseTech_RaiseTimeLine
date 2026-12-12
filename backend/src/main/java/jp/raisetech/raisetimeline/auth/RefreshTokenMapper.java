package jp.raisetech.raisetimeline.auth;

import java.time.Instant;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * refresh_tokensの読み書き（MyBatis）。日時の判定にはDBのnow()ではなくアプリのClockの値を渡す。
 * MyBatisにはUUIDの型の変換が無いため、family_idは文字列でやり取りしてSQLで変換する。
 */
@Mapper
public interface RefreshTokenMapper {

    record Row(long id, long userId, String familyId, Instant expiresAt, Instant usedAt, Instant revokedAt) {}

    @Insert("INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)"
            + " VALUES (#{userId}, CAST(#{familyId} AS uuid), #{tokenHash}, #{expiresAt})")
    void insert(@Param("userId") long userId, @Param("familyId") String familyId, @Param("tokenHash") String tokenHash,
            @Param("expiresAt") Instant expiresAt);

    /** 同じトークンの同時のrefreshを1件ずつ処理するため、行をロックして読む。 */
    @Select("SELECT id, user_id, family_id::text AS family_id, expires_at, used_at, revoked_at FROM refresh_tokens"
            + " WHERE token_hash = #{tokenHash} FOR UPDATE")
    Row findByHashForUpdate(String tokenHash);

    @Update("UPDATE refresh_tokens SET used_at = #{now} WHERE id = #{id}")
    void markUsed(@Param("id") long id, @Param("now") Instant now);

    /**
     * 系列の行をロックする。作り直しの途中なら、そのコミットを待つ。
     * 待った後の次の文（revokeFamily）は、作り直しで足された行も見えるため、失効し損ねない。
     */
    @Select("SELECT id FROM refresh_tokens WHERE family_id = CAST(#{familyId} AS uuid) FOR UPDATE")
    java.util.List<Long> lockFamily(String familyId);

    @Update("UPDATE refresh_tokens SET revoked_at = #{now} WHERE family_id = CAST(#{familyId} AS uuid) AND revoked_at IS NULL")
    void revokeFamily(@Param("familyId") String familyId, @Param("now") Instant now);
}
