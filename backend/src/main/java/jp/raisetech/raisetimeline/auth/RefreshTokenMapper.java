package jp.raisetech.raisetimeline.auth;

import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * refresh_tokensの読み書き（MyBatis）。SQLは同じパッケージの階層のRefreshTokenMapper.xmlにある。
 * 日時の判定にはDBのnow()ではなくアプリのClockの値を渡す。
 * MyBatisにはUUIDの型の変換が無いため、family_idは文字列でやり取りしてSQLで変換する。
 */
@Mapper
public interface RefreshTokenMapper {

    record Row(long id, long userId, String familyId, Instant expiresAt, Instant usedAt, Instant revokedAt) {}

    void insert(@Param("userId") long userId, @Param("familyId") String familyId, @Param("tokenHash") String tokenHash,
            @Param("expiresAt") Instant expiresAt);

    /** 同じトークンの同時のrefreshを1件ずつ処理するため、行をロックして読む。 */
    Row findByHashForUpdate(String tokenHash);

    void markUsed(@Param("id") long id, @Param("now") Instant now);

    /**
     * 系列の行をロックする。作り直しの途中なら、そのコミットを待つ。
     * 待った後の次の文（revokeFamily）は、作り直しで足された行も見えるため、失効し損ねない。
     */
    List<Long> lockFamily(String familyId);

    void revokeFamily(@Param("familyId") String familyId, @Param("now") Instant now);
}
