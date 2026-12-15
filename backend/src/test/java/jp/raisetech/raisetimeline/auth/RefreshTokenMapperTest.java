package jp.raisetech.raisetimeline.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.UUID;
import jp.raisetech.raisetimeline.MapperTest;
import jp.raisetech.raisetimeline.TestRows;
import jp.raisetech.raisetimeline.auth.RefreshTokenMapper.Row;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

@MapperTest
class RefreshTokenMapperTest {

    static final Instant EXPIRES = Instant.parse("2026-01-08T00:00:00Z");
    static final Instant EARLIER = Instant.parse("2026-01-01T00:00:00Z");
    static final Instant LATER = Instant.parse("2026-01-02T00:00:00Z");

    @Autowired
    RefreshTokenMapper tokens;

    @Autowired
    TestRows rows;

    final String family = UUID.randomUUID().toString();
    long userId;

    @BeforeEach
    void createUser() {
        userId = rows.user("taro");
    }

    /** DBには64文字のハッシュだけが入るため、1文字を並べて作る。 */
    static String hash(String c) {
        return c.repeat(64);
    }

    long insert(String familyId, String hash) {
        tokens.insert(userId, familyId, hash, EXPIRES);
        return rows.one(Long.class, "SELECT id FROM refresh_tokens WHERE token_hash = ?", hash);
    }

    @Test
    void 保存したトークンをハッシュで取れ使用も失効もしていない() {
        long id = insert(family, hash("a"));
        insert(family, hash("b"));

        assertThat(tokens.findByHashForUpdate(hash("a"))).isEqualTo(new Row(id, userId, family, EXPIRES, null, null));
        assertThat(tokens.findByHashForUpdate(hash("c"))).isNull();
    }

    @Test
    void 使用済みにするのは指定した行だけ() {
        long used = insert(family, hash("a"));
        long unused = insert(family, hash("b"));

        tokens.markUsed(used, LATER);

        assertThat(tokens.findByHashForUpdate(hash("a"))).isEqualTo(new Row(used, userId, family, EXPIRES, LATER, null));
        assertThat(tokens.findByHashForUpdate(hash("b"))).isEqualTo(new Row(unused, userId, family, EXPIRES, null, null));
    }

    @Test
    void 系列のロックはその系列の行だけを返す() {
        long first = insert(family, hash("a"));
        long second = insert(family, hash("b"));
        insert(UUID.randomUUID().toString(), hash("c"));

        assertThat(tokens.lockFamily(family)).containsExactlyInAnyOrder(first, second);
        assertThat(tokens.lockFamily(UUID.randomUUID().toString())).isEmpty();
    }

    @Test
    void 失効は系列の未失効の行だけに付き失効済みの日時とほかの系列は変わらない() {
        insert(family, hash("a"));
        tokens.revokeFamily(family, EARLIER);
        insert(family, hash("b"));
        insert(UUID.randomUUID().toString(), hash("c"));

        tokens.revokeFamily(family, LATER);

        assertThat(tokens.findByHashForUpdate(hash("a")).revokedAt()).isEqualTo(EARLIER);
        assertThat(tokens.findByHashForUpdate(hash("b")).revokedAt()).isEqualTo(LATER);
        assertThat(tokens.findByHashForUpdate(hash("c")).revokedAt()).isNull();
    }
}
