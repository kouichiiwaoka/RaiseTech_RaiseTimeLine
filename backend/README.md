# バックエンド（Spring Boot）

RaiseTimeLineのAPIです。使う技術と版は[技術構成書](../docs/technical-architecture.md)にあります。

## 現在できること

- 起動時に、Flywayで[データベース設計書](../docs/database-design.md)の6つの表と、ログインの状態を保存する表を作る
- `GET /api/health`で、APIとDBが動いているかを返す
- 登録・ログイン・ログアウトと自分の情報の取得（`/api/auth/csrf`・`signup`・`login`・`logout`・`me`。項目は[技術構成書のAPIの一覧](../docs/technical-architecture.md#apiの一覧)）
- 上のAPIと`/api/health`のほかは、ログインしていなければ401を返す。データを変えるリクエストはCSRFトークンが無いと403を返す
- エラーを[共通の形](#エラーの応答の形)で返す

投稿・いいね・コメント・プロフィール・フォローのAPIはまだありません。

ログインを試すときは、先に`GET /api/auth/csrf`で受け取ったCookieの`XSRF-TOKEN`の値を、`X-XSRF-TOKEN`ヘッダーに付けて送ります。

## 利用上の制限

- ログインの失敗の回数に上限はありません。

## ローカルで必要なもの

- Java 25（Eclipse Temurin）。Gradleは付属のWrapper（`backend/gradlew`）を使うため、入れる必要はありません
- Docker Desktop。ローカルのDBとテストのDBをコンテナで動かします

## ローカルでの起動と停止

開発用のMacで動かす手順です。リポジトリのルートで実行します。

```bash
# Docker Desktop（止まっていれば）、PostgreSQL、バックエンドの順に起動する。前景で動き続ける
scripts/start-backend.sh
```

```bash
# 別のターミナルで確認する
curl -s http://127.0.0.1:8082/api/health
# => {"status":"ok","db":"ok"}。DBに問い合わせできないときは503と {"status":"ng","db":"ng"}
```

```bash
# バックエンドとPostgreSQLを止める。ほかのコンテナが無ければ Docker Desktop も終了する
scripts/stop-local.sh
```

| 場所 | ローカルの待ち受け |
|---|---|
| API | 127.0.0.1:8082 |
| PostgreSQL（[docker/compose.yaml](../docker/compose.yaml)） | 127.0.0.1:5433。DB名・ユーザー名は`raisetimeline` |

ローカルのDBはパスワードを持たないtrust方式です。`.env`は要りません。このMacのほかのプロセスからは認証なしで入れるため、架空のデータだけを入れます。データはDockerのボリューム`raisetimeline_postgres-data`に残ります。パスワードの無いDBと`application.yml`の接続先はローカル用で、本番では使いません。

## 本番での起動

本番の置き場所（AWSかどうか）は未決定です（[技術構成書の未決定事項](../docs/technical-architecture.md#未決定事項)）。決まったら、起動・停止・設定の渡し方を`docs/deployment.md`にまとめ、ここからリンクします。

## テスト

```bash
# Docker Desktopを起動してから、リポジトリのルートで実行する
backend/gradlew -p backend test --rerun
```

テストはTestcontainersで使い捨てのPostgreSQL（`postgres:18.7`）を起動して使い、ローカルのDB（5433番）にはつながりません。Docker Desktopが止まっていると失敗します。DBを使うテストは`@Transactional`で最後にロールバックします。ログインのAPIのテストは実際のサーバーに送るためコミットされますが、DBはテストが終わるとコンテナごと消えます。

## エラーの応答の形

```json
{"message":"入力内容を確かめてください","errors":[{"field":"name","message":"入力してください"}]}
```

`errors`は項目ごとの理由で、項目に関係しないエラーでは空の配列です。処理の中では`ApiException`に状態コードと項目を渡して投げます。状態コードの使い分けは[技術構成書](../docs/technical-architecture.md#エラーの応答)にあります。

| 起きたこと | 状態コード |
|---|---|
| `@Valid`の検証に失敗（`errors`に項目ごとの理由） | 400 |
| JSONが読めない、パラメーターの不足や型の違い | 400 |
| ログインしていない、ログインの失敗 | 401 |
| CSRFトークンが無いか一致しない | 403 |
| 登録済みのメールアドレス・ユーザーID（`errors`に項目） | 409 |
| 存在しないパス | 404。`/api`のパスは、ログインしていなければ401 |
| 許されないメソッド（`Allow`ヘッダーも返す） | 405 |
| 対応していない`Content-Type`・`Accept` | 415・406 |
| 画像1枚が5MB、リクエスト全体が25MBを超える | 413 |
| 想定外の例外 | 500。内部の詳細は応答に出さず、ログに残す |

## フォルダ構成

| 場所 | 内容 |
|---|---|
| `src/main/java/jp/raisetech/raisetimeline/` | 機能ごとのパッケージ（今は`health`・`error`・`auth`（ログインとSpring Securityの設定）・`user`（usersのMyBatisのMapper）・`validation`） |
| `src/main/resources/application.yml` | ローカルの待ち受けとDBの接続先、アップロードの上限、セッションの期限、MyBatisの設定 |
| `src/main/resources/db/migration/` | Flywayのマイグレーション |
| `src/test/java/` | テスト。`TestcontainersConfiguration`がテスト用のDBを用意する |
