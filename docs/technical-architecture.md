# 技術構成書

使う技術と全体の構造を決める文書です。アプリはまだ無く、以下はこれから作る構成です。

## 採用する技術

バージョンは2026年12月11日に公開情報で確かめました。細かいパッチ版は、アプリの土台を作るときに決めて固定します。

| 場所 | 技術 | 系列 | 根拠 |
|---|---|---|---|
| 画面 | React | 19.3 | [React](https://endoflife.date/react)の最新の系列 |
| 画面 | TypeScript | 7.0 | [npm](https://registry.npmjs.org/typescript/latest)の最新版。周辺の道具が対応しているかは土台を作るときに確かめる |
| 画面 | Vite | 8.4 | [npm](https://registry.npmjs.org/vite/latest)の最新版 |
| 画面の開発環境 | Node.js | 26 | [最新のLTS](https://endoflife.date/nodejs)。2029年4月30日まで修正が出る |
| API | Java（Eclipse Temurin） | 25 | [最新のLTS](https://endoflife.date/eclipse-temurin)。2033年9月30日まで修正が出る |
| API | Spring Boot | 4.2 | [最新の系列](https://endoflife.date/spring-boot)。2027年12月31日まで無償の修正が出る。[Java 17から27に対応](https://docs.spring.io/spring-boot/system-requirements.html) |
| DB | PostgreSQL | 18 | [2030年11月14日まで修正が出る](https://endoflife.date/postgresql)。19は2026年11月に出たばかりで最初の修正版がまだ無いため、18を選ぶ |

主なライブラリと道具は次のとおりです。

| 用途 | 技術 | 選ぶ理由 |
|---|---|---|
| 画面の切り替え | React Router | 投稿の詳細をURLで直接開けるようにする |
| ログインと権限 | Spring Security | パスワードのハッシュ化、ログイン状態の管理、CSRF対策がそろっている |
| ログイン状態の保存 | Spring Session JDBC | PostgreSQLに保存し、APIを再起動してもログインを続けられる |
| DBの操作 | Spring Data JPA | 基本の保存と取得をまとめて書ける。件数の集計はJPQLかSQLで書く |
| 表の作成と変更 | Flyway | 表の変更をSQLファイルで順番に管理できる |
| APIのビルド | Gradle | 付属のWrapperでバージョンをそろえられる |
| APIのテスト | JUnit、Testcontainers | 本番と同じ種類のDBで制約まで確かめられる |
| 画面のテスト | Vitest、React Testing Library | Viteの設定を共用でき、利用者の操作に近い形で確かめられる |
| ローカルのDB | Docker Compose | バージョンとポートをファイルで固定できる |

## 全体の構造

```mermaid
flowchart LR
    B["ブラウザ"] -->|127.0.0.1:5175| V["Vite（Reactの画面）"]
    V -->|/apiを中継| A["Spring Boot 127.0.0.1:8082"]
    A --> D[("PostgreSQL 127.0.0.1:5433")]
    A --> F["画像の保存先"]
```

画面とAPIは同じオリジンに見せます。開発中はViteが`/api`で始まるリクエストをSpring Bootへ渡すため、CORSの設定は要りません。

リポジトリは`frontend/`に画面、`backend/`にAPIを置きます。APIは機能（ユーザー、投稿、いいね、コメント、フォロー、画像）ごとにパッケージを分け、それぞれをController（受け取り）、Service（処理と権限）、Repository（DB）に分けます。

## AWSで公開する場合の構成案

画像の保存先にAmazon S3を使うことは決定しています。サーバーをAWSに置くかは未決定で、次の図は、置く場合に考えているALB・EC2・RDSを前提にした案です。

![AWSの構成案。ブラウザからALB、EC2の順に通信し、EC2がRDSとS3を使う](diagrams/aws-architecture.drawio.svg)

図を変えるときは、元ファイルの[aws-architecture.drawio](diagrams/aws-architecture.drawio)をdraw.ioで編集し、SVGに書き出し直します。

| 場所 | 役割と設定の案 |
|---|---|
| ALB | インターネットからの入口。HTTPSを受けてEC2へ渡す。2つ以上のAZのサブネットが要る |
| EC2 | nginxがビルドしたReactの画面を返し、`/api`で始まるリクエストを同じEC2のSpring Bootへ渡す。画面とAPIが同じオリジンになり、CORSの設定が要らない。台数は1台から始める |
| RDS | 投稿などのデータとログインの状態を保存する。インターネットからは接続できないようにする |
| S3 | 投稿の画像を保存する。公開アクセスをすべて止め、読み書きはEC2のIAMロールだけに許可する |

- 通信はセキュリティグループで絞る。EC2の80番はALBからだけ、RDSの5432番はEC2からだけ受ける。Spring Bootの8082番は外から受けない。
- nginxが受け取るリクエストの大きさの上限は、[エラーの応答](#エラーの応答)に書いた25MBに合わせる。標準の1MBのままだと画像を投稿できない。
- EC2はパブリックサブネットに置く。プライベートサブネットに置くと、外への通信に有料のNATゲートウェイなどが要るためです。
- 画像もALBとSpring Bootを通して返し、ログインしているかを確かめる。ブラウザからS3へは直接つながない。
- ログインの状態はRDSにあるため、EC2を2台以上に増やしてもログインが続く。

## ログインの方式

サーバー側で状態を持つセッション方式を使います。JWTをブラウザに保存する方式に比べ、ログアウトした時点でサーバー側から無効にでき、JavaScriptから読める場所に認証の情報を置かずに済むためです。

- セッションIDはCookieに入れ、`HttpOnly`と`SameSite=Lax`を付ける。HTTPSで公開するときは`Secure`も付ける。
- 有効期間は最後の操作から7日間とし、ログインしたときにセッションIDを作り直す。
- データを変えるリクエストにはCSRFトークンを求める。画面はCookieからトークンを読み、ヘッダーに付けて送る。
- パスワードはBCryptでハッシュにする。

## 画像の保存

- 保存と取得の処理をインターフェースに分け、開発中はローカルのディレクトリに保存する。ディレクトリはGitの対象外にする。
- 公開する環境ではAmazon S3に保存する。インターフェースは変えず、実装だけを差し替える。
- 画像は`/api/images/{id}`から返し、ログインしているかを毎回確かめる。保存先のURLは画面に渡さない。
- 受け取った画像は、先に寸法だけを読んで画素数を確かめてから展開し、向きを直して保存し直す。これで付加情報が消える。メモリの使い過ぎを防ぐため、1枚ずつ処理する。
- 返すときは`Content-Type`をDBの値にし、`X-Content-Type-Options: nosniff`を付ける。

## APIの一覧

`/api/auth/signup`・`/api/auth/login`・`/api/auth/csrf`のほかは、ログインが必要です。

| メソッドとパス | 内容 | 成功 | 機能 |
|---|---|---|---|
| `GET /api/auth/csrf` | CSRFトークンを受け取る | 204 | F-01、F-02 |
| `POST /api/auth/signup` | 登録してログインする | 201 | F-01 |
| `POST /api/auth/login` | ログインする | 200 | F-02 |
| `POST /api/auth/logout` | ログアウトする | 204 | F-03 |
| `GET /api/auth/me` | ログイン中の自分の情報を返す | 200 | F-02 |
| `GET /api/posts?scope=following&before={id}` | 投稿を新しい順に20件返す。`scope`を省略すると全員、`following`ならフォロー中の人と自分の投稿を返す。`before`は省略できる | 200 | F-04 |
| `POST /api/posts` | 投稿する。本文と画像を`multipart/form-data`で送る | 201 | F-05、F-06 |
| `GET /api/posts/{id}` | 投稿を1件返す | 200 | F-08 |
| `DELETE /api/posts/{id}` | 自分の投稿を削除する | 204 | F-07 |
| `PUT /api/posts/{id}/like` | いいねを付け、今の状態と数を返す | 200 | F-09 |
| `DELETE /api/posts/{id}/like` | いいねを外し、今の状態と数を返す | 200 | F-09 |
| `GET /api/posts/{id}/comments?after={id}` | コメントを古い順に20件返す。`after`は省略できる | 200 | F-08 |
| `POST /api/posts/{id}/comments` | コメントする | 201 | F-10 |
| `DELETE /api/comments/{id}` | 自分のコメントを削除する | 204 | F-11 |
| `GET /api/images/{id}` | 画像を返す | 200 | F-04、F-08、F-12、F-13 |
| `GET /api/users/{handle}` | プロフィールを返す。メールアドレスは含めない | 200 | F-13 |
| `GET /api/users/{handle}/posts?before={id}` | その人の投稿を新しい順に20件返す。`before`は省略できる | 200 | F-13 |
| `PUT /api/users/me` | 自分の表示名と自己紹介を変える。ユーザーIDは3文字以上のため`me`とは重ならない | 200 | F-14 |
| `GET /api/users?handlePrefix={文字}&after={handle}` | ユーザーIDの先頭が一致する人を、ユーザーIDの順に20人返す。`after`は省略できる | 200 | F-17 |
| `PUT /api/users/{handle}/follow` | フォローし、今の状態と相手のフォロワーの数を返す。自分が相手なら400を返す | 200 | F-15 |
| `DELETE /api/users/{handle}/follow` | フォローを解除し、今の状態と相手のフォロワーの数を返す | 200 | F-15 |
| `GET /api/users/{handle}/following?before={id}` | フォロー中の人を、フォローした日時の新しい順に20人返す。`before`は省略できる | 200 | F-16 |
| `GET /api/users/{handle}/followers?before={id}` | フォロワーを、フォローされた日時の新しい順に20人返す。`before`は省略できる | 200 | F-16 |

一覧は、項目の配列と、続きがあるかを返します。投稿には、投稿した人の表示名とユーザーID、いいねの数、自分がいいねしたか、コメントの数を含めます。

プロフィールには投稿・フォロー中・フォロワーの数と、自分がフォローしているかを含めます。検索とフォローの一覧のユーザーには、表示名、ユーザーID、自己紹介、自分がフォローしているかを含めます。フォローの一覧では、続きを取る基準になる`follows`の`id`も返します。

### エラーの応答

| 状態コード | 場面 |
|---|---|
| 400 | 入力がルールに合わない。項目ごとの理由を返す |
| 401 | ログインしていない、期限切れ、ログインの失敗 |
| 403 | ほかの人の投稿・コメントの削除、CSRFトークンの不一致 |
| 404 | 対象の投稿・コメント・画像・ユーザーが無い |
| 409 | メールアドレスかユーザーIDが登録済み。どちらの項目かを返す |
| 413 | 画像が1枚5MBを超える、またはリクエスト全体が上限を超える |
| 500 | サーバーの異常。内部の詳細は返さない |

リクエスト全体の上限は25MBとします。5MBの画像4枚と本文を送れる大きさです。

## ローカルのポート

| 場所 | ポート |
|---|---|
| 画面（Vite） | 127.0.0.1:5175 |
| API（Spring Boot） | 127.0.0.1:8082 |
| DB（PostgreSQL） | 127.0.0.1:5433 |

RaiseTechの前の課題のアプリ（5173・8080・5432と、5174・8081・3306）と同時に動かせる番号です。PostgreSQLの標準の5432は前の課題が使っているため、5433にします。

## 未決定事項

| 項目 | 決める時期 |
|---|---|
| サーバーをAWS（ALB・EC2・RDS）に置くか、費用、独自ドメインとHTTPSの証明書 | アプリがローカルで動いた後 |
| 画面のデータ取得とフォームのライブラリ、CSSの書き方、静的解析の道具 | アプリの土台を作るとき |
| 各技術とライブラリのパッチ版 | アプリの土台を作るとき |
| 写真の向きを読み取るライブラリ | 画像の添付を作るとき |
