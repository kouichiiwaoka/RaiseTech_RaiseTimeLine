package jp.raisetech.raisetimeline.auth;

import java.io.Serial;
import java.util.Collection;
import java.util.List;
import org.springframework.security.core.CredentialsContainer;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

/**
 * ログイン中のユーザー。ログインの状態としてspring_session_attributesに保存されるため、
 * idとユーザーIDだけを残し、パスワードのハッシュは照合の後に消す。
 */
public class LoginUser implements UserDetails, CredentialsContainer {

    @Serial
    private static final long serialVersionUID = 1L;

    private final long id;
    private final String handle;
    private String passwordHash;

    public LoginUser(long id, String handle, String passwordHash) {
        this.id = id;
        this.handle = handle;
        this.passwordHash = passwordHash;
    }

    public long getId() {
        return id;
    }

    @Override
    public String getUsername() {
        return handle;
    }

    @Override
    public String getPassword() {
        return passwordHash;
    }

    @Override
    public Collection<? extends GrantedAuthority> getAuthorities() {
        return List.of();
    }

    @Override
    public void eraseCredentials() {
        passwordHash = null;
    }
}
