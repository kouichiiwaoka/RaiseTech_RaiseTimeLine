-- ログインの方式をセッションからJWTに切り替える（Issue #18）。
-- セッションの表を消すため、適用すると保存されていたログインの状態はすべて消える。

DROP TABLE SPRING_SESSION_ATTRIBUTES;
DROP TABLE SPRING_SESSION;

-- リフレッシュトークン。値そのものは保存せず、SHA-256のハッシュ（16進64文字）だけを持つ。
-- 1回のログインから作り直しで続くトークンは同じ family_id を持ち、再使用を見つけたら系列ごと失効させる。
CREATE TABLE refresh_tokens (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    family_id   uuid NOT NULL,
    token_hash  char(64) NOT NULL UNIQUE,
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz,
    revoked_at  timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX refresh_tokens_family_id_idx ON refresh_tokens (family_id);
CREATE INDEX refresh_tokens_user_id_idx ON refresh_tokens (user_id);
