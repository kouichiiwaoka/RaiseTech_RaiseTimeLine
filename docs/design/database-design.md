# データベース設計書

データの持ち方を決める文書です。DBはPostgreSQLを使います。入力のルールの正本は[機能仕様書](functional-specification.md#入力のルール)で、ここにはDBで守る制約を書きます。

## ER図

```mermaid
erDiagram
    users ||--o{ posts : "投稿する"
    users ||--o{ comments : "コメントする"
    users ||--o{ likes : "いいねする"
    users ||--o{ follows : "フォローする"
    users ||--o{ follows : "フォローされる"
    posts ||--o{ post_images : "画像を持つ"
    posts ||--o{ comments : "コメントが付く"
    posts ||--o{ likes : "いいねが付く"

    users {
        bigint id PK
        varchar email UK
        varchar password_hash
        varchar handle UK
        varchar display_name
        varchar bio
        timestamptz created_at
    }
    posts {
        bigint id PK
        bigint user_id FK
        varchar body
        timestamptz created_at
    }
    post_images {
        bigint id PK
        bigint post_id FK
        smallint position
        varchar storage_key UK
        varchar content_type
        integer width
        integer height
    }
    likes {
        bigint post_id PK,FK
        bigint user_id PK,FK
        timestamptz created_at
    }
    comments {
        bigint id PK
        bigint post_id FK
        bigint user_id FK
        varchar body
        timestamptz created_at
    }
    follows {
        bigint id PK
        bigint follower_id FK
        bigint followee_id FK
        timestamptz created_at
    }
```

1人のユーザーは複数の投稿・コメント・いいねを持ちます。`likes`はユーザーと投稿、`follows`はユーザー同士の多対多の関係を表す表です。

## テーブル定義

`id`は`GENERATED ALWAYS AS IDENTITY`で採番します。すべての列を`NOT NULL`とし、`created_at`の初期値は`now()`とします。

### users（ユーザー）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| `id` | `bigint` | 主キー | 内部の番号 |
| `email` | `varchar(254)` | 一意、`CHECK (email = lower(email))` | 小文字に直したメールアドレス |
| `password_hash` | `varchar(255)` | - | BCryptのハッシュ |
| `handle` | `varchar(15) COLLATE "C"` | 一意、`CHECK (handle ~ '^[a-z0-9_]{3,15}$')` | 画面の「ユーザーID」 |
| `display_name` | `varchar(30)` | `CHECK (display_name <> '')` | 表示名 |
| `bio` | `varchar(160)` | 初期値は空文字 | 自己紹介 |
| `created_at` | `timestamptz` | - | 登録した日時 |

### posts（投稿）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| `id` | `bigint` | 主キー | タイムラインの並び順にも使う |
| `user_id` | `bigint` | 外部キー（`users.id`） | 投稿した人 |
| `body` | `varchar(280)` | `CHECK (body <> '')` | 本文 |
| `created_at` | `timestamptz` | - | 投稿した日時 |

### post_images（投稿の画像）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| `id` | `bigint` | 主キー | 画像のURLに使う |
| `post_id` | `bigint` | 外部キー（`posts.id`、`ON DELETE CASCADE`） | 付いている投稿 |
| `position` | `smallint` | `CHECK (position BETWEEN 1 AND 4)`、`post_id`と組で一意 | 並び順。4枚までの上限も兼ねる |
| `storage_key` | `varchar(100)` | 一意 | 保存先でのファイル名。UUIDで作り、元のファイル名は使わない |
| `content_type` | `varchar(20)` | `CHECK (content_type IN ('image/jpeg', 'image/png'))` | 画像の種類 |
| `width` | `integer` | `CHECK (width > 0)` | 向きを直した後の幅 |
| `height` | `integer` | `CHECK (height > 0)` | 向きを直した後の高さ |

### likes（いいね）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| `post_id` | `bigint` | 主キーの1列目、外部キー（`posts.id`、`ON DELETE CASCADE`） | いいねされた投稿 |
| `user_id` | `bigint` | 主キーの2列目、外部キー（`users.id`） | いいねした人 |
| `created_at` | `timestamptz` | - | いいねした日時 |

`post_id`と`user_id`の組を主キーにし、1人が同じ投稿に2つ付けられないことをDBで保証します。

### comments（コメント）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| `id` | `bigint` | 主キー | コメントの並び順にも使う |
| `post_id` | `bigint` | 外部キー（`posts.id`、`ON DELETE CASCADE`） | コメントされた投稿 |
| `user_id` | `bigint` | 外部キー（`users.id`） | コメントした人 |
| `body` | `varchar(280)` | `CHECK (body <> '')` | 本文 |
| `created_at` | `timestamptz` | - | コメントした日時 |

### follows（フォロー）

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| `id` | `bigint` | 主キー | 一覧の並び順にも使う |
| `follower_id` | `bigint` | 外部キー（`users.id`）、`followee_id`と組で一意 | フォローした人 |
| `followee_id` | `bigint` | 外部キー（`users.id`）、`CHECK (follower_id <> followee_id)` | フォローされた人 |
| `created_at` | `timestamptz` | - | フォローした日時 |

組の一意制約で二重のフォローを、`CHECK`で自分へのフォローを防ぎます。

## 索引

主キーと一意制約で作られる索引のほかに、次を作ります。

| 表 | 列 | 使う場面 |
|---|---|---|
| `comments` | `(post_id, id)` | 投稿ごとのコメントの取得と件数 |
| `posts` | `(user_id, id)` | プロフィールと「フォロー中」のタイムラインでの投稿の取得、投稿の件数 |
| `follows` | `(follower_id, id)` | フォロー中の人の一覧と数 |
| `follows` | `(followee_id, id)` | フォロワーの一覧と数 |

ユーザー検索には、`users.handle`の一意制約の索引を使います。`COLLATE "C"`を付けると、先頭が一致するものを探す`LIKE`でも索引が使われます。

## データの扱い方

### いいねとコメントの数

件数の列は持たず、`likes`と`comments`の行を数えます。増減の更新漏れや、同時の操作によるずれが起きないためです。タイムラインでは、表示する20件分の数を、投稿の取得と同じ1文の問い合わせで返します。プロフィールに出す投稿の数も、`posts`の行を数えます。

数え方は、内側の問い合わせで`posts`を表示する件数（21件）まで絞り、その行ごとに`likes`と`comments`を数えるサブクエリを付けます。数えるのは表示する分だけで、どちらも主キーか`(post_id, id)`の索引で数えます。`likes`と`comments`を両方JOINして`GROUP BY`すると行が掛け算になり数がずれるため、その形にはしません。投稿した人とコメントした人は`users`とJOINして同じ文で取り、1件ずつ問い合わせません（N+1を起こさない）。画像を足すときも、表示する分の`post_images`を`post_id IN (...)`の1回で取り、投稿ごとに振り分けます。

いいねを付ける操作は`INSERT ... ON CONFLICT DO NOTHING`で行い、同時に2回届いても1行だけにします。投稿が無いときは外部キー違反にせず、`INSERT ... SELECT ... WHERE EXISTS`で挿入しないようにします。コメントの作成も同じ形です。

### フォローとユーザー検索

- フォロー中とフォロワーの数も列を持たず、`follows`の行を数える。
- フォローする操作も`INSERT ... ON CONFLICT DO NOTHING`で行う。
- 「フォロー中」のタイムラインは、`follows`で自分がフォローしている人の投稿と、自分の投稿を取る。
- ユーザー検索は`handle LIKE '入力%'`の形で探す。`_`は`LIKE`で任意の1文字を表すため、入力の`_`はエスケープし、値は文字列の連結ではなくパラメーターで渡す。

### 一覧の続きの取得

ページ番号ではなく、最後に表示した行の`id`（ユーザー検索は`handle`）を基準に取ります。途中で投稿の追加や削除があっても、重複や抜けを起こさないためです。

- タイムラインとプロフィールの投稿は`id`の大きい順で、基準より小さいものを取る。
- コメントは`id`の小さい順で、基準より大きいものを取る。
- フォローの一覧は`follows.id`の大きい順で、基準より小さいものを取る。
- ユーザー検索は`handle`の小さい順で、基準より大きいものを取る。
- 続きの有無は、21件取って判定する。

### 削除

投稿とコメントは行を実際に削除します。投稿を削除すると、外部キーの`ON DELETE CASCADE`で画像の情報・いいね・コメントも消えます。ユーザーを削除する機能は無いため、`users`への外部キーには連動した削除を付けません。

### 画像ファイル

画像の本体はDBに入れず、ファイルとして保存します。保存先は[技術構成書](technical-architecture.md#画像の保存)にあります。

- 投稿するときは、ファイルを保存してからDBへ書き込む。DBへの書き込みに失敗したら、保存したファイルを消す。
- 削除するときは、DBの削除が確定してからファイルを消す。ファイルを消せなかったら、ログに`storage_key`を残す。この時点でDBに情報が無いため、画像は画面からもAPIからも見られない。

### 日時

`timestamptz`で保存し、日本時間への変換は画面で行います。

## ログイン状態の保存

ログインの状態は、リフレッシュトークンの表`refresh_tokens`に保存します。認証のための表のため、ER図には含めません。表は`V3__replace_session_with_refresh_tokens.sql`で作ります。V2で作ったSpring Sessionの表（`spring_session`・`spring_session_attributes`）はV3で消します。適用すると、それまでのログインの状態はすべて消えます。

| 列 | 型 | 内容 |
|---|---|---|
| `id` | `bigint`（自動採番） | 主キー |
| `user_id` | `bigint` | `users`の`id`。ユーザーを消すと行も消える |
| `family_id` | `uuid` | 1回のログインから作り直しで続くトークンの系列。索引あり |
| `token_hash` | `char(64)`、一意 | トークンのSHA-256のハッシュ（16進）。値そのものは保存しない |
| `expires_at` | `timestamptz` | 期限。作った時点から7日 |
| `used_at` | `timestamptz` | 作り直しに使った日時。使う前は空 |
| `revoked_at` | `timestamptz` | 失効させた日時（ログアウト、再使用の検知）。失効前は空 |
| `created_at` | `timestamptz` | 作った日時 |

期限切れ・失効した行を消す仕組みはまだ無く、行は増え続けます。

## ログインの試行回数の保存

続けて失敗したログインの回数は、表`login_attempts`に保存します（`V4__create_login_attempts.sql`）。登録の無いメールアドレスも数えるため、`users`への外部キーは付けず、ER図には含めません。

| 列 | 型 | 内容 |
|---|---|---|
| `email_hash` | `char(64)` | 主キー。小文字に直したメールアドレスのSHA-256のハッシュ（16進）。メールアドレスそのものは保存しない |
| `attempts` | `integer`、`CHECK (attempts > 0)` | 続けて試した回数 |
| `expires_at` | `timestamptz` | 最後に数えた試行の15分後。過ぎたら0回とみなす |

- パスワードを照合する前に、`INSERT ... ON CONFLICT DO UPDATE ... WHERE`の1文で1回分を数える。上限に達していれば0行になり、照合せずに断る。照合の後に数えると、同時に多数届いたときに上限より多く試せるため。
- ログインに成功したら行を消す。期限切れの行は、次に誰かがログインするときに消す。
- 掃除、数える処理、成功したときの削除は、1文ずつ確定する。1つのトランザクションにまとめると、失敗の応答で数えた分が取り消され、ほかのログインとのデッドロックも起きうるため。

## 初期データ

本番にもローカルにも、初期データはありません。ローカルで使うデータは、画面かAPIから架空のユーザーを登録して作ります。パフォーマンステストだけは、`perf/seed.sql`の架空のデータを使い捨てのDBに入れます。
