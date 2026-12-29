-- 続けて失敗したログインの回数。登録の無いメールアドレスも数えるため、usersとは結び付けない。
-- メールアドレスは個人情報のため、SHA-256のハッシュ（16進64文字）だけを持つ。
CREATE TABLE login_attempts (
    email_hash char(64) PRIMARY KEY,
    attempts   integer NOT NULL CHECK (attempts > 0),
    expires_at timestamptz NOT NULL
);
