package jp.raisetech.raisetimeline.auth;

import java.time.Instant;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * login_attemptsの読み書き（MyBatis）。SQLは同じパッケージの階層のLoginAttemptMapper.xmlにある。
 * 日時の判定にはDBのnow()ではなくアプリのClockの値を渡す。
 */
@Mapper
public interface LoginAttemptMapper {

    /**
     * 1回分を数え、期限をexpiresAtまで延ばす。期限切れなら1回目から数え直す。
     * 期限内にmax回まで数えていれば、何も変えずに0を返す。数えたら1を返す。
     */
    int count(@Param("emailHash") String emailHash, @Param("max") int max, @Param("now") Instant now,
            @Param("expiresAt") Instant expiresAt);

    void delete(String emailHash);

    void deleteExpired(Instant now);
}
