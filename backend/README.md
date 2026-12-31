# バックエンド（Spring Boot）

RaiseTimeLineのAPIです。使う技術と版は[技術構成書](../docs/design/technical-architecture.md)にあります。

## 現在できること

- 起動時に、Flywayで[データベース設計書](../docs/design/database-design.md)の6つの表と、リフレッシュトークンの表、ログインの試行回数の表を作る
- `GET /api/health`で、APIとDBが動いているかを返す
- 登録・ログイン・トークンの作り直し・ログアウトと自分の情報の取得（`/api/auth/signup`・`login`・`refresh`・`logout`・`me`。項目は[技術構成書のAPIの一覧](../docs/design/technical-architecture.md#apiの一覧)、方式は[ログインの方式](../docs/design/technical-architecture.md#ログインの方式)）
- 登録を招待コードで限る。環境変数`APP_INVITE_CODE`（半角の英数字で16文字以上）で渡し、本番では必須。ローカルで未設定なら、確かめずに登録できる
- 同じメールアドレスで5回続けてログインに失敗したら、15分の間ログインを断る（[ログインのルール](../docs/design/functional-specification.md#ログインf-02)）
- 文章の投稿の作成・1件の取得・本人による削除と、タイムラインの一覧（全員・フォロー中、`before`で続き）（`/api/posts`。項目は[技術構成書の投稿のAPI](../docs/design/technical-architecture.md#投稿のapi)）
- 投稿にJPEG・PNGの画像を4枚まで付け、ログインした人が`GET /api/images/{id}`で取得する。保存する前に写真の向きを直し、撮影場所などの付加情報を取り除く（[画像の保存](../docs/design/technical-architecture.md#画像の保存)）。ローカルでは`backend/data/images`に保存する
- いいねの付け外しと、コメントの一覧・作成・本人による削除（[いいね・コメントのAPI](../docs/design/technical-architecture.md#いいねコメントのapi)）
- プロフィールとその人の投稿の取得、自分の表示名・自己紹介の変更、ユーザーIDの先頭でのユーザー検索、フォローの付け外しとフォロー中・フォロワーの一覧（`/api/users`。項目は[ユーザーのAPI](../docs/design/technical-architecture.md#ユーザーのapi)）
- 上のAPIと`/api/health`のほかは、アクセストークンが無いか正しくなければ401を返す
- 応答にXSS対策のヘッダー（`Content-Security-Policy`など）を付ける
- エラーを[共通の形](#エラーの応答の形)で返す
- リクエストごとに番号を付け、応答の`X-Request-Id`ヘッダーで返し、ログに残す（[ローカルのログ](#ローカルのログ)）
- 起動中は`http://127.0.0.1:8082/swagger-ui.html`でAPI仕様書（Swagger UI）を開ける（[API仕様書](../docs/design/technical-architecture.md#api仕様書)）。ログインせずに開ける。本番では無効

画像の保存先は設定で選びます。ローカルではディレクトリ、本番ではS3です（[画像の保存](../docs/design/technical-architecture.md#画像の保存)）。自動テストは、S3の代わりのコンテナを使います。

ログインを試すときは、登録かログインの応答の`accessToken`を`Authorization: Bearer <accessToken>`ヘッダーに付けて送ります。アクセストークンは5分で切れるため、`refresh_token`のCookieを付けて`POST /api/auth/refresh`を呼んで取り直します。

アクセストークンの署名の鍵は環境変数`APP_JWT_SECRET`（base64で32バイト以上）で渡します。ローカルで未設定なら起動ごとに乱数の鍵を作るため、再起動すると発行済みのアクセストークンは使えなくなります（refreshで取り直せます）。

## 利用上の制限

- 他人がそのメールアドレスでログインの失敗を続けると、本人も15分の間ログインできません。ログイン中の端末は使い続けられます。
- 同じメールアドレスのログインが同時に届き、直前の失敗と合わせて5回を超えると、正しいパスワードでも一部が断られることがあります。
- ログアウトした後も、発行済みのアクセストークンは期限（最長5分）まで使えます。
- すべての端末のログインをまとめて切ることはできません。
- 同じリフレッシュトークンでrefreshを同時に2回呼ぶと、再使用とみなされてログインし直しになります。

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

ローカルのDBはパスワードを持たないtrust方式です。`.env`は要りません。このMacのほかのプロセスからは認証なしで入れるため、架空のデータだけを入れます。データはDockerのボリューム`raisetimeline_postgres-data`に残ります。パスワードの無いDBと`application-local.yml`の接続先はローカル用で、本番では使いません。

## ローカルのログ

起動した画面には文章で、`backend/logs/raisetimeline.log`には1件1行のJSONで出ます。1回の操作を調べるときは、応答の`X-Request-Id`の値で絞り込みます。

```bash
grep '<X-Request-Idの値>' backend/logs/raisetimeline.log
```

項目の意味、読み方、書いてはいけない情報は[監視運用設計書](../docs/design/monitoring-design.md#ログの設計)にあります。

## 本番での起動

本番はAWSのECS Fargateで動かします（[技術構成書の本番の構成](../docs/design/technical-architecture.md#本番の構成)）。イメージの配置と、本番の起動・停止は[デプロイ手順](../docs/deployment.md)にあります。利用者はCloudFrontを通して使います。

渡す値は[本番で渡す環境変数](../docs/design/technical-architecture.md#本番で渡す環境変数)にあります。

### 本番のイメージのビルドと確認

リポジトリのルートで実行します。本番のCPU（ARM）向けのイメージです。IntelのMacでも、このままビルドできます。

```bash
docker buildx build --platform linux/arm64 --load -t raisetimeline-api backend
```

本番の設定はTLSを使えるDBにしかつながらないため、ローカルのDB（5433番）では起動しません。ローカルで試すときは、テスト用のスクリプトでTLSを有効にした使い捨てのDBを使います。値はすべて架空のものです。

```bash
# TLSだけを受けるDB。APIを確かめるポート（18082）もここで開ける
docker run -d --rm --name raisetimeline-check-db -p 127.0.0.1:18082:8082 \
  -e TLS_NAMES=DNS:localhost -e POSTGRES_DB=timeline -e POSTGRES_USER=app_user -e POSTGRES_PASSWORD=dummy-password \
  -v "$PWD/backend/src/test/resources/tls/enable-tls.sh:/docker-entrypoint-initdb.d/enable-tls.sh:ro" postgres:18.7
```

```bash
# DBの準備が終わってから（10秒ほど）、証明書を確かめるCAを取り出す
docker cp raisetimeline-check-db:/var/lib/postgresql/18/docker/ca.crt /tmp/raisetimeline-check-ca.crt
```

```bash
# DBと同じネットワークで、本番と同じ大きさ（0.5 vCPU、2GB）に制限してAPIを起動する。画像はS3でなくコンテナの中に置く
docker run -d --rm --platform linux/arm64 --name raisetimeline-check-api --network container:raisetimeline-check-db \
  --cpus 0.5 --memory 2g -v /tmp/raisetimeline-check-ca.crt:/run/ca.crt:ro -e DB_SSL_ROOT_CERT=/run/ca.crt \
  -e DB_HOST=localhost -e DB_NAME=timeline -e DB_USERNAME=app_user -e DB_PASSWORD=dummy-password \
  -e APP_IMAGES_STORAGE=local -e APP_INVITE_CODE=DummyInviteCode1 \
  -e APP_JWT_SECRET=ZHVtbXktc2VjcmV0LWZvci10ZXN0LTMyLWJ5dGVzLWxvbmc= raisetimeline-api
```

起動には1分ほどかかります。起動に失敗するとコンテナがログごと消えるため、原因を調べるときは`-d`を外して実行します。

```bash
# 起動したら応答する
curl -s http://127.0.0.1:18082/api/health
# => {"status":"ok","db":"ok"}
```

```bash
# API、DBの順に止める。どちらも止めると消える
docker stop raisetimeline-check-api raisetimeline-check-db
```

IntelのMacでは、ARMのイメージはエミュレーションで動くため、起動に時間がかかります。速さやメモリを測るときは、`--platform linux/amd64`でビルドしたイメージを使います。

## テスト

```bash
# Docker Desktopを起動してから、リポジトリのルートで実行する
backend/gradlew -p backend test --rerun
```

テストはTestcontainersで使い捨てのPostgreSQL（`postgres:18.7`）を起動して使い、ローカルのDB（5433番）にはつながりません。S3に保存するテストは、S3の代わりになるコンテナ（`adobe/s3mock:5.2.3`）を使い、AWSにはつながりません。Docker Desktopが止まっていると失敗します。DBを使うテストは`@Transactional`で最後にロールバックします。ログインのAPIのテストは実際のサーバーに送るためコミットされますが、DBはテストが終わるとコンテナごと消えます。

APIを通しで確かめる結合テストと、コントローラーと例外の変換だけを確かめるテスト（`*UnitTest`）、サービスの判断だけを確かめるテスト（`*ServiceTest`）、MyBatisのMapperだけを確かめるテスト（`*MapperTest`）があります。コントローラーとサービスのテストはDBを使わないため、`--tests '*UnitTest' --tests '*ServiceTest'`を付けて絞れば、Docker Desktopを起動せずに実行できます。どの層で何を確かめているかは[バックエンドのテストの層と重なり](../docs/testing/backend-test-matrix.md)にあります。

### 静的解析

```bash
backend/gradlew -p backend checkstyleMain checkstyleTest spotbugsMain
```

Checkstyleで書き方、SpotBugsで不具合や脆弱性になりやすいコードを調べます。指摘があると失敗し、内容は`backend/build/reports/checkstyle/`と`backend/build/reports/spotbugs/`に出ます。`build`でも動きます。規則と外し方は[テスト運用ルール](../operations/testing-rules.md#静的解析の規則と外し方)にあります。

静的解析とテストは、PRのたびにGitHub Actionsでも実行します（文書だけのPRを除く）。

## DBの表や列を変える手順

表の作成と変更は、`src/main/resources/db/migration/`のSQLファイルで行います。APIの起動時に、Flywayがまだ適用していないファイルを番号の順に実行します。ローカル、テスト、本番のどれでも同じです。

1. 今ある最大の番号に1を足し、`V<番号>__<内容>.sql`の名前でファイルを作る。番号の後の`_`は2つで、内容は英小文字と`_`で書く（例：`V4__create_login_attempts.sql`）。
2. 変更のSQLを書く。すでに行のある表に`NOT NULL`の列を足すときは、既定値を付ける。付けないと、データのあるDBで失敗する。データベース設計書の「テーブル定義」にある6つの表は、すべての列が`NOT NULL`。ここにNULLを許す列を足すときは、その説明も直す。
3. APIが使う問い合わせ（`src/main/resources/jp/raisetech/raisetimeline/<機能>/*Mapper.xml`）と、値を受け渡すJavaのコード、テストを直す。APIの項目が変わるなら、画面の`frontend/src/api/`と、それを使う画面も直す。
4. 下の表の文書のうち、当てはまるものを直す。
5. [テスト](#テスト)を実行する。空のDBに最初のファイルから順に適用されるため、SQLの誤りはここで分かる。データのあるDBでの失敗は分からないので、データを入れたローカルのDBでも起動して確かめる。

| 変えたもの | 一緒に直すもの |
|---|---|
| 表、列、制約、索引 | [データベース設計書](../docs/design/database-design.md)のER図、テーブル定義、索引 |
| APIが受け取る項目、返す項目 | [技術構成書のAPIの一覧](../docs/design/technical-architecture.md#apiの一覧) |
| 入力できる文字や長さ | [機能仕様書の入力のルール](../docs/design/functional-specification.md#入力のルール)と、[画面設計書](../docs/design/screen-design.md)の文言 |
| パフォーマンステストで使う表 | `perf/seed.sql` |

一度適用したファイルは、コメントも含めて変えません。Flywayが中身を照合し、違っていると起動に失敗するためです。直すときは、次の番号のファイルを足します。

本番では、APIを前の版に戻してもDBは戻りません。変更によっては前の版が動かなくなるため、書く前に[前の版に戻す](../docs/deployment.md#前の版に戻す)の注意を読みます。

## エラーの応答の形

```json
{"message":"入力内容を確かめてください","errors":[{"field":"name","message":"入力してください"}]}
```

`errors`は項目ごとの理由で、項目に関係しないエラーでは空の配列です。リクエストの`Accept`がJSONを受け付けなくても、エラーはこの形で返します。処理の中では`ApiException`に状態コードと項目を渡して投げます。状態コードの使い分けは[技術構成書](../docs/design/technical-architecture.md#エラーの応答)にあります。

| 起きたこと | 状態コード |
|---|---|
| `@Valid`の検証に失敗（`errors`に項目ごとの理由） | 400 |
| JSONが読めない、パラメーターの不足や型の違い、`%`の書き方の誤り | 400 |
| アクセストークンが無い・期限切れ・正しくない、使えないリフレッシュトークン、ログインの失敗 | 401 |
| 招待コードが無いか違う（`errors`に項目） | 400 |
| 登録済みのメールアドレス・ユーザーID（`errors`に項目） | 409 |
| ログインの失敗が続いたため断った | 429 |
| 存在しないパス | 404。`/api`のパスは、ログインしていなければ401 |
| 許されないメソッド（`Allow`ヘッダーも返す） | 405 |
| 対応していない`Content-Type`・`Accept` | 415・406 |
| 画像1枚が5MB、リクエスト全体が25MB、JSONの本文が16KBを超える | 413 |
| 想定外の例外 | 500。内部の詳細は応答に出さず、ログに残す |

## フォルダ構成

| 場所 | 内容 |
|---|---|
| `src/main/java/jp/raisetech/raisetimeline/` | 機能ごとのパッケージ（`health`・`error`・`auth`（ログインとSpring Securityの設定）・`post`・`image`・`like`・`comment`・`user`（プロフィール・検索・フォロー）・`validation`・`logging`（リクエストごとの記録）・`openapi`（API仕様書の題名と認証の付け方）・`config`（本番で必要な値の確認）） |
| `src/main/resources/application.yml` | どの環境でも使う設定。アップロードの上限、トークンの期限と鍵の扱い（`app.jwt`）、招待コード（`app.signup`）、ログ、MyBatis |
| `src/main/resources/application-local.yml` | ローカルだけの設定。DBの接続先、鍵とCookieのゆるめ方、API仕様書。プロファイルを指定しなければ使われる |
| `src/main/resources/application-prod.yml` | 本番だけの設定。DBの接続先とTLS、待ち受け、標準出力のログ |
| `Dockerfile`、`.dockerignore` | 本番のイメージの作り方と、ビルドに渡すファイル |
| `src/main/resources/db/migration/` | Flywayのマイグレーション |
| `config/` | 静的解析の規則（`checkstyle/checkstyle.xml`）と、外す指摘と理由（`spotbugs/exclude.xml`） |
| `src/test/java/` | テスト。`TestcontainersConfiguration`がテスト用のDBを用意し、`@MapperTest`がMapperだけ、`@ControllerTest`がコントローラーだけのテストの設定をまとめる |
