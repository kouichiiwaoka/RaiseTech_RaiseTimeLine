package jp.raisetech.raisetimeline.auth;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** ログインの照合に使うユーザーの単体テスト（SpringとDBを使わない）。 */
class LoginUserTest {

    @Test
    void 名前はユーザーIDで照合の後はハッシュだけを消す() {
        LoginUser user = new LoginUser(11, "hanako", "hash");
        assertThat(user.getPassword()).isEqualTo("hash");

        user.eraseCredentials();

        assertThat(user.getPassword()).isNull();
        assertThat(user.getUsername()).isEqualTo("hanako");
        assertThat(user.getId()).isEqualTo(11);
    }
}
