# 技術構成書

使う技術と全体の構造を決める文書です。今できることは、APIが[バックエンドのREADME](../../backend/README.md#現在できること)、画面が[画面のREADME](../../frontend/README.md)にあります。

## 採用する技術

バージョンは2026年12月11日に公開情報で確かめました。APIの側と画面の側は、2026年12月12日に次のパッチ版に固定しました。

| 技術 | 固定した版 | 書いてある場所 |
|---|---|---|
| Java（Eclipse Temurin） | 25（Gradleのtoolchainで指定。手元は25.0.5.1） | `backend/build.gradle` |
| Spring Boot | 4.2.1。ライブラリの版はSpring Bootの管理に従う | `backend/build.gradle` |
| Gradle | 9.8.2 | `backend/gradle/wrapper/gradle-wrapper.properties` |
| PostgreSQL | 18.7 | `docker/compose.yaml`、テストの`TestcontainersConfiguration` |
| React、React DOM | 19.3.1 | `frontend/package.json` |
| React Router | 8.5.4 | `frontend/package.json` |
| TypeScript | 7.0.2 | `frontend/package.json` |
| Vite | 8.4.2（`@vitejs/plugin-react` 6.3.1） | `frontend/package.json` |
| Vitest | 5.1.2（jsdom 31.2.0、React Testing Library 16.3.3） | `frontend/package.json` |
| カバレッジの道具 | JaCoCo 0.8.16（Gradleの`jacoco`プラグインで版を固定）、`@vitest/coverage-v8` 5.1.2（Vitestと同じ版） | `backend/build.gradle`、`frontend/package.json` |
| 静的解析の道具 | Oxlint 1.100.0、Checkstyle 14.6.0（Gradleの`checkstyle`プラグイン）、SpotBugs 4.10.5（Gradleの`com.github.spotbugs` 6.5.15）、Find Security Bugs 1.14.0（SpotBugsに足す規則） | `frontend/package.json`、`backend/build.gradle` |
| CI | GitHub Actionsの`ubuntu-24.04`。Temurin 25、Node.js 26、Google Chromeは実行環境に入っている版 | `.github/workflows/ci.yml` |
| PIT | 1.31.1（Gradleの`info.solidsoft.pitest` 1.19.0、`pitest-junit5-plugin` 1.2.3、`pitest-history-plugin` 0.0.1） | `backend/build.gradle` |
| Stryker | 10.2.0（`@stryker-mutator/core`と`@stryker-mutator/vitest-runner`） | `frontend/package.json` |
| Playwright | 1.66.1（`@playwright/test`。ブラウザはダウンロードせず、入っているGoogle Chromeを使う） | `frontend/package.json` |
| k6 | 手元は2.4.0（2026年12月28日にHomebrewで導入）。版の固定はしていない | - |
| Terraform | 1.17系（手元とCIは1.17.2。CIは版とハッシュを固定）。AWSプロバイダは6.75.0 | `infra/terraform/versions.tf`、`infra/bootstrap/main.tf`、それぞれの`.terraform.lock.hcl`、`.github/workflows/ci.yml` |
| Terraformの点検の道具 | tflintのAWS用プラグインは0.50.0。tflint本体とTrivyの版は固定していない | `infra/terraform/.tflint.hcl` |
| 依存ライブラリの検査の道具 | CIのTrivyは0.76.2（版とハッシュを固定）。手元のTrivyの版は固定していない。画面はNode.jsに付くnpm | `.github/workflows/ci.yml` |
| Node.jsの型定義 | `@types/node` 26.6.12（設定ファイルとE2Eテストの型チェックだけに使う） | `frontend/package.json` |
| Node.js | 26（手元は26.7.0。版の固定はしていない） | - |

| 場所 | 技術 | 系列 | 根拠 |
|---|---|---|---|
| 画面 | React | 19.3 | [React](https://endoflife.date/react)の最新の系列 |
| 画面 | TypeScript | 7.0 | [npm](https://registry.npmjs.org/typescript/latest)の最新版。Vite・Vitestで型チェック・ビルド・テストが通ることを土台を作るときに確かめた |
| 画面 | Vite | 8.4 | [npm](https://registry.npmjs.org/vite/latest)の最新版 |
| 画面の開発環境 | Node.js | 26 | [最新のLTS](https://endoflife.date/nodejs)。2029年4月30日まで修正が出る |
| API | Java（Eclipse Temurin） | 25 | [最新のLTS](https://endoflife.date/eclipse-temurin)。2033年9月30日まで修正が出る |
| API | Spring Boot | 4.2 | [最新の系列](https://endoflife.date/spring-boot)。2027年12月31日まで無償の修正が出る。[Java 17から27に対応](https://docs.spring.io/spring-boot/system-requirements.html) |
| DB | PostgreSQL | 18 | [2030年11月14日まで修正が出る](https://endoflife.date/postgresql)。19は2026年11月に出たばかりで最初の修正版がまだ無いため、18を選ぶ |

主なライブラリと道具は次のとおりです。

| 用途 | 技術 | 選ぶ理由 |
|---|---|---|
| 画面の切り替え | React Router | 投稿の詳細をURLで直接開けるようにする |
| ログインと権限 | Spring Security | パスワードのハッシュ化、JWTの検証、セキュリティヘッダーがそろっている |
| アクセストークン | Spring SecurityのOAuth2 Resource Server（Nimbus JOSE + JWT） | JWT（HS256）の作成と検証を、Spring Securityの認証の流れのまま扱える |
| DBの操作 | MyBatis（MyBatis Spring Boot Starter 4.1.0とMyBatis 3.5.20。Spring Bootの管理外のため版を`backend/build.gradle`で固定。Starterが入れる3.5.19は脆弱性のある部品を含むため、本体の版も指定する） | SQLをそのまま書けるため、一覧の続きの取得や件数の集計を、DB設計書の索引に合わせて書きやすい。SQLはMapperのXMLに書く。XMLは`src/main/resources/`の、インターフェースと同じパッケージの階層に同じ名前（例：`jp/raisetech/raisetimeline/post/PostMapper.xml`）で置き、`namespace`をインターフェースの完全修飾名にする。MyBatisがインターフェースと一緒に読むため、`mybatis.mapper-locations`は設定しない |
| API仕様書 | springdoc-openapi 3.3.0（`springdoc-openapi-starter-webmvc-ui`。Spring Bootの管理外のため版を`backend/build.gradle`で固定） | コントローラーから仕様書（OpenAPI）とSwagger UIを自動で作れ、コードと仕様書がずれない。使い方は[API仕様書](#api仕様書) |
| 写真の向きの読み取り | metadata-extractor 2.22.0（Spring Bootの管理外のため版を`backend/build.gradle`で固定） | JPEGのExifから向きを読める。画像の展開と書き直しはJava標準のImageIOで行う |
| 画像のS3への保存 | AWS SDK for Java 2.61.8の`s3`（Spring Bootの管理外のため版を`backend/build.gradle`で固定） | ECSのタスクロールの認証情報を自動で使え、アクセスキーを渡さずに済む |
| 表の作成と変更 | Flyway | 表の変更をSQLファイルで順番に管理できる |
| APIのビルド | Gradle | 付属のWrapperでバージョンをそろえられる |
| APIのテスト | JUnit、Testcontainers、MyBatis Spring Boot Starter Test 4.1.0（MyBatis本体のStarterと同じ版に固定） | 本番と同じ種類のDBで制約まで確かめられる。`@MybatisTest`でMapperだけを起動して確かめられる |
| 画面のテスト | Vitest、React Testing Library | Viteの設定を共用でき、利用者の操作に近い形で確かめられる |
| 画面の静的解析 | Oxlint | TypeScript本体に依存せず、TypeScript 7.0でも使える。Reactのフックの誤りも調べられる。ESLintで使うtypescript-eslintは、2026年12月29日の時点でTypeScript 6.1未満までの対応 |
| APIの静的解析 | Checkstyle、SpotBugs（Find Security Bugsを足す） | Checkstyleは書き方、SpotBugsはコンパイル後のクラスから不具合や脆弱性になりやすいコードを調べ、見つけるものが重ならない |
| 依存ライブラリの検査 | Trivy、npm audit | Trivyは、jarの中に埋め込まれたライブラリまで調べられる。npm auditはNode.jsに付いていて、本番用の依存だけに絞れる |
| CI | GitHub Actions | コードと同じGitHubで動き、結果をマージの条件にできる。公開リポジトリは無料で使える |
| テストの検出力の確認 | PIT、Stryker | 実装を少しずつ壊し、失敗しないテストを見つけられる。JUnitとVitestのテストをそのまま使え、前回の結果を使い回せる |
| E2Eテスト | Playwright | 本物のブラウザで画面、API、DBをつないで確かめられる。画面とAPIの起動と停止、時計の操作、複数の利用者を分けたブラウザのコンテキストがそろっている |
| パフォーマンステスト（APIとDB） | k6 | 操作の割合と人数をコードで書け、95%の時間などの基準を外れると失敗の終了コードを返す。JavaもNode.jsの依存も足さずに使える |
| パフォーマンステスト（画面） | Playwright | E2Eテストで導入済みのため依存を足さずに、ログインした画面と操作の両方を、回線とCPUを遅くした条件でも測れる |
| ローカルのDB | Docker Compose | バージョンとポートをファイルで固定できる |

## 全体の構造

次の図はローカルの構造です。本番の構造は[本番の構成](#本番の構成)にあります。

```mermaid
flowchart LR
    B["ブラウザ"] -->|127.0.0.1:5175| V["Vite（Reactの画面）"]
    V -->|/apiを中継| A["Spring Boot 127.0.0.1:8082"]
    A --> D[("PostgreSQL 127.0.0.1:5433")]
    A --> F["画像の保存先"]
```

画面とAPIは同じオリジンに見せます。ローカルではViteが`/api`で始まるリクエストをSpring Bootへ渡すため、CORSの設定は要りません。

リポジトリは`frontend/`に画面、`backend/`にAPIを置きます。APIは機能（ユーザー、投稿、いいね、コメント、フォロー、画像）ごとにパッケージを分け、それぞれをController（受け取り）、Service（処理と権限）、Repository（DB）に分けます。

画面では、データ取得とフォームのライブラリを使いません。APIは`frontend/src/api/client.ts`からブラウザの`fetch`で呼び、CSSは`frontend/src/styles.css`にまとめて書きます。

## ローカルと本番の違い

本番はAWSにあり、確認や発表のときだけ作って動かします。操作の決まりは[AWSの操作](../../operations/aws-operations.md)にあります。アプリの側の設定の値は[本番のためにアプリで変える箇所](#本番のためにアプリで変える箇所)にあります。

| 項目 | ローカル | 本番 |
|---|---|---|
| 画面の配信 | Viteの開発サーバー（127.0.0.1:5175） | ビルドした画面をS3に置き、CloudFrontから返す |
| API | Spring Boot（127.0.0.1:8082） | ECS FargateのSpring Boot。8082番はALBからだけ受ける |
| DB | Docker ComposeのPostgreSQL（127.0.0.1:5433）。パスワードの無いtrust方式 | RDSのPostgreSQL。パスワードとTLSで接続する |
| 画像の保存先 | ローカルのディレクトリ（Gitの対象外） | Amazon S3 |
| 秘密の値 | 要らない（JWTの鍵は未設定なら起動ごとに作る） | SSM Parameter Storeに置き、環境変数で渡す |
| 通信 | HTTP | ブラウザとCloudFrontの間はHTTPS。Cookieに`Secure`を付ける |
| 起動・停止の手順 | [backend/README.md](../../backend/README.md#ローカルでの起動と停止) | [デプロイ手順](../deployment.md) |

自動テストは、ローカルのDBとは別に、Testcontainersが使い捨てのPostgreSQLを立てて使います。E2Eテストは、ローカルのPostgreSQLのコンテナの中に使い捨てのDB`raisetimeline_e2e`を作り、画面を127.0.0.1:5185、APIを127.0.0.1:8092で動かします（`scripts/run-e2e.sh`）。パフォーマンステストは、同じコンテナの中に使い捨てのDB`raisetimeline_perf`を作り、APIを127.0.0.1:8093で動かします（`scripts/run-perf.sh`）。画面を測る`browser`では、ビルドした画面を127.0.0.1:5185で動かします。どちらも開発用のDB、画像、ログ、ポートとは分けています。

監視の項目とログの設計は[監視運用設計書](monitoring-design.md)にあります。

## 本番の構成

本番はAWSの東京リージョンに置き、サーバー（EC2）を持たない構成にします。Terraformのコードは`infra/terraform`にあります。

![AWSの構成。ブラウザはCloudFrontにつなぎ、画面はS3、APIは内部ALBを通してFargateのSpring Bootが返す。Spring BootがRDSと画像用のS3を使う](../diagrams/aws-architecture.drawio.svg)

図を変えるときは、元ファイルの[aws-architecture.drawio](../diagrams/aws-architecture.drawio)をdraw.ioで編集し、SVGに書き出し直します。

| 場所 | 役割と設定 |
|---|---|
| CloudFront | インターネットからのただ1つの入口。HTTPSを受け、`/api/*`は内部ALBへ、ほかは画面用のS3へ渡す。画面とAPIが同じオリジンになり、CORSの設定が要らない |
| S3（画面用） | ビルドしたReactの画面を置く。公開アクセスをすべて止め、CloudFrontからだけOAC（オリジンアクセスコントロール）で読める |
| 内部ALB | CloudFrontのVPCオリジンから受けて、Fargateへ渡す。プライベートサブネットに置く。2つ以上のAZのサブネットが要る |
| ECS Fargate | Spring Bootのコンテナを動かす。ARM、0.5 vCPU、メモリ2GBの1タスクから始める |
| RDS | 投稿などのデータとリフレッシュトークンを保存する。PostgreSQL 18.7、`db.t4g.micro`、Single-AZ、gp3の20GB。プライベートサブネットに置き、インターネットからは接続できないようにする |
| S3（画像用） | 投稿の画像を保存する。画面用とはバケットを分け、公開アクセスをすべて止め、読み書きはFargateのタスクロールだけに許可する |
| そのほか | コンテナのイメージはECR、ログはCloudWatch Logs、秘密の値はSSM Parameter StoreのSecureStringに置く。異常はCloudWatchのアラームで見張る（[監視項目](monitoring-design.md#監視項目)） |

### 構成を選んだ理由

- ALBを置くのは、Fargateのタスクが作り直すたびに別のIPアドレスになり、CloudFrontの接続先に直接は指定できないためです。API Gatewayは[リクエストの上限が10MB](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html)で、25MBまで受ける画像の投稿が通りません。
- 独自ドメインは使わず、`cloudfront.net`のドメインとその証明書で公開します。ドメインの費用と証明書の管理が要らないためです。
- ALBを内部向けにするのは、パスワードとトークンをインターネットに平文で流さないためです。独自ドメインが無いと、公開したALBに証明書を付けられません。VPCオリジンなら、CloudFrontとALBの間はインターネットを通りません。
- Fargateをパブリックサブネットに置いてパブリックIPを付けるのは、ECRなどへの通信に有料のNATゲートウェイを使わないためです。外からの受信は、下のセキュリティグループで止めます。

### 本番のネットワーク

| 項目 | 設定 |
|---|---|
| VPC | `10.30.0.0/16` |
| AZ | AZ IDが`apne1-az1`と`apne1-az4`の2つ。AZの名前との対応はアカウントごとに違うため、IDで指定する |
| パブリックサブネット | `10.30.1.0/24`、`10.30.2.0/24`。Fargateを置く。インターネットゲートウェイへの経路と、S3のゲートウェイエンドポイントを付ける |
| プライベートサブネット | `10.30.11.0/24`、`10.30.12.0/24`。内部ALBとRDSを置く。VPCの外への経路は無い |

セキュリティグループで通す通信は次だけです。

| 対象 | 受信 | 送信 |
|---|---|---|
| 内部ALB | CloudFront（AWSが管理するIPの一覧）から80番 | Fargateの8082番 |
| Fargate | ALBから8082番 | RDSの5432番、443番（ECR、SSM、CloudWatch Logs、S3。宛先のIPが決まらないため宛先は絞らない） |
| RDS | Fargateから5432番 | なし |

### 本番のデータと秘密の値の置き場所

| 対象 | 設定 |
|---|---|
| RDS | DB名とユーザー名は`raisetimeline`。アプリはこのマスターユーザーで接続する。保存時に暗号化し、TLSの無い接続は、RDSの既定のパラメータグループ（`rds.force_ssl`が1）が断る。版は自動で上げない |
| S3（画像用） | 公開アクセスとACLを止め、S3の鍵（SSE-S3）で暗号化する。版は残さない |
| ECR | 同じタグの上書きを断り、push時に脆弱性を検査する。新しい5件だけを残す |
| SSM Parameter Store | `/raisetech-raisetimeline/db-password`（`DB_PASSWORD`）、`/raisetech-raisetimeline/jwt-secret`（`APP_JWT_SECRET`）、`/raisetech-raisetimeline/invite-code`（`APP_INVITE_CODE`）。どれもTerraformが英数字の乱数で作るSecureStringで、stateには値が残らない |

秘密の値の変え方は[AWSの操作の「秘密の値」](../../operations/aws-operations.md#秘密の値)にあります。

### 本番のAPIの実行

| 対象 | 設定 |
|---|---|
| タスク | ARM、0.5 vCPU、2GBを1つ。起動に時間がかかるため、開始から120秒はヘルスチェックの失敗で作り直さない。新しい版が起動できなければ前の版に戻す |
| 内部ALB | 80番で受けて8082番へ渡す。ヘルスチェックは`/api/health`を15秒ごと。アイドルタイムアウトは標準の60秒で、APIの接続の維持（75秒）より短くする |
| 実行ロール | イメージの取得、ロググループへの書き込み、3つの秘密の値の受け渡し |
| タスクロール | 画像用のS3の`GetObject`・`PutObject`・`DeleteObject`・`ListBucket` |
| ログ | CloudWatch Logsの`/raisetech-raisetimeline/api`。保存期間は7日 |

### 本番の入口と画面の配信

| 対象 | 設定 |
|---|---|
| 画面（`/api/*`以外） | HTTPで来たらHTTPSへ移す。圧縮して返す。`assets/`は1年、`index.html`は`no-cache`で置く。無いファイルはS3の403のまま返す |
| 画面のURL | 最後の区切りに`.`が無いパスを、CloudFront Functionsで`/index.html`に書き換える（`infra/terraform/functions/rewrite-spa-url.js`） |
| 画面のヘッダー | CSPは`default-src 'none'`から始め、自分のオリジンのスクリプト、書式、通信と、`blob:`の画像だけを許す。`Strict-Transport-Security`（1年）、`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy`も付ける |
| API（`/api/*`） | HTTPSだけを受け、HTTPは403で断る。キャッシュせず、ヘッダー、Cookie、クエリをすべてALBへ渡す。ヘッダーはSpring Securityが付けたまま返す |
| ALBの応答を待つ時間 | 60秒。ALBのアイドルタイムアウトと同じ |
| 配信の範囲 | 日本を含む`PriceClass_200`。証明書は`cloudfront.net`のもの。WAFとアクセスログは、使うときだけ動かす環境のため付けない |

60秒を超えるとCloudFrontが504を返し、画面には保存できなかった旨が出ます。CloudFrontは投稿を送り直しませんが、APIの側では保存が終わることがあります。待つ時間を延ばすときは、ALBのアイドルタイムアウトと、それより長くするAPIの接続の維持（75秒）も一緒に延ばします。

### 作るときに守る設定

- 通信はセキュリティグループで絞る。ALBの80番はCloudFrontからだけ、Fargateの8082番はALBからだけ、RDSの5432番はFargateからだけ受ける。
- `/api/*`はキャッシュを無効にし、`Authorization`ヘッダー・Cookie・クエリをすべてALBへ渡し、すべてのメソッドを許可する。
- 画面のURL（`/posts/1`など）を直接開けるように、CloudFront Functionsで`/index.html`に書き換える。`/api/*`以外の経路だけに付ける。CloudFrontのカスタムエラーレスポンスは、APIの403と404までHTMLに変えるため使わない。
- 画面を返す応答に、CloudFrontでCSPなどのヘッダーを付ける。`img-src`に`blob:`を含める理由は[ログインの方式](#ログインの方式)にある。
- [VPCオリジンの条件](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)に合わせ、ALBのサブネットはAZ IDが`apne1-az3`のAZを避け、VPCにインターネットゲートウェイを付ける。
- CloudFrontは従量課金で使う。定額の[FreeとProのプラン](https://aws.amazon.com/cloudfront/pricing/)は、VPCの中のオリジンに対応していない。
- CloudFrontがALBの応答を待つ時間は[標準で30秒](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html)。大きい画像4枚の投稿は、CloudFrontを通して1件で約28秒、2件同時で最大約50秒かかった（[コンテナのイメージ](#コンテナのイメージ)）ため、待つ時間を60秒に延ばす。余裕は約10秒で、3件以上が重なると超える見込み。
- 画像もSpring Bootを通して返し、ログインしているかを確かめる。ブラウザやCloudFrontから画像用のS3へは直接つながない。
- 画像用のS3へは、無料のゲートウェイエンドポイントを通す。タスクロールには`s3:ListBucket`も付ける。無いと、[ファイルが無いときに404でなく403が返り](https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html)、欠落と権限の誤りを見分けられない。
- 画像の展開に最大で約480MBを使うため、`MaxRAMPercentage`でヒープの上限を広げる（イメージで設定済み）。標準の4分の1（2GBなら512MB）のままにしない。
- ALBのヘルスチェックには`/api/health`を使う。DBが止まると503になり、ECSがタスクを作り直し続ける。
- 使わない間に`terraform destroy`ですべて消せる設定にする。RDSは削除の保護を付けず、最後のスナップショットと自動バックアップを残さない。S3のバケットとECRのリポジトリは、中身があっても消せるようにする。
- リフレッシュトークンはRDSにあり、アクセストークンの署名の鍵を全タスクで同じにすれば、タスクを2つ以上に増やしてもログインが続く。タスクの間で時刻がずれると、アクセストークンの期限の境目で401が出ることがある。

### 費用の目安

本番は確認や発表のときだけ作り、使わない間はデータも含めてすべて`destroy`します（[使わない間の`destroy`](../../operations/aws-operations.md#使わない間のdestroy)）。費用は作ってから消すまで1時間に約0.09ドルで、月に20時間なら約1.8ドルです。消している間に残るのはstateのS3バケットと予算の通知だけで、費用はほぼかかりません。

次の表は、東京リージョンで月に730時間動かし続けた場合の、税別の金額です（2026年12月29日に確認）。

| 項目 | 単価 | 月額 |
|---|---|---|
| Fargate（ARM、0.5 vCPU、2GB） | 1 vCPUが1時間0.04045ドル、1GBが1時間0.00442ドル | 約21.2ドル |
| FargateのパブリックIPv4アドレス | 1時間0.005ドル | 約3.7ドル |
| ALB | 1時間0.0243ドル | 約17.7ドル |
| RDS（`db.t4g.micro`と20GB） | 1時間0.025ドル、1GBが月0.138ドル | 約21.0ドル |
| 合計 | - | 約64ドル |

- S3、ECR、CloudWatch Logs、CloudFrontと、ALBの処理量（LCU）の費用は含めていない。VPCオリジンの追加料金は、[CloudFrontの料金表](https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/)に記載が無い。
- 単価は、AWSが公開している東京リージョンの価格表による（[Fargate](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonECS/current/ap-northeast-1/index.csv)、[ALB](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSELB/current/ap-northeast-1/index.csv)、[RDS](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRDS/current/ap-northeast-1/index.csv)、[パブリックIPv4](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonVPC/current/ap-northeast-1/index.csv)）。
- CloudWatchのアラームは12個で、無料の10個を超える2個が月に0.2ドル。ログから作る指標は6個で、無料の10個に収まる（[価格表](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCloudWatch/current/ap-northeast-1/index.csv)。2026年12月30日に確認）。無料の分は、アカウント全体で数える。
- Fargateを0タスクにしてRDSを止めるだけでは、ALBとRDSのストレージに月約20.5ドルかかるため、`destroy`する。
- 予算の通知は月5ドルに置く（[AWSの操作](../../operations/aws-operations.md#決まっていること)）。約57時間動かすと届くため、`destroy`のし忘れに気付ける。[通知だけの予算は無料](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/)。

### 本番のためにアプリで変える箇所

環境で変わる値は、Spring Bootのプロファイルで分けます。共通の値は`application.yml`、ローカルの値は`application-local.yml`、本番の値は`application-prod.yml`にあります。プロファイルを指定しなければローカルになり、本番のイメージは`prod`を指定します。安全に関わる値は共通の側に厳しい方を書き、ローカルだけでゆるめます。

| 箇所 | ローカル | 本番 |
|---|---|---|
| 待ち受けるアドレス（`server.address`） | `127.0.0.1` | `0.0.0.0`。ALBから届くようにする |
| DBの接続（`spring.datasource`） | ローカルのDBに固定。TLSは使わない | 接続先を環境変数で渡す。TLSを使い、証明書の発行元と接続先の名前も確かめる（`sslmode=verify-full`）。確かめられなければ起動しない |
| トークン（`app.jwt`） | `require-secret`と`cookie-secure`が`false` | どちらも`true` |
| 招待コード（`app.signup`） | `require-invite-code`が`false`。未設定なら確かめずに登録できる | `true`。無いか、半角の英数字で16文字以上でなければ起動しない |
| ログ（`logging`） | 画面に文章、ファイルにJSON | 標準出力にJSON。ファイルには出さない |
| API仕様書（`springdoc`） | 有効 | 無効 |
| 画像の保存（`app.images`） | ディレクトリ（`storage`が`local`）。`backend/data/images`に置く | S3（`storage`が`s3`）。バケット名を環境変数で渡す |

#### 本番で渡す環境変数

「必須」の値が1つでも無いか空なら、DBにつなぐ前に、足りない名前をログに出して起動を止めます。

| 環境変数 | 内容 | 必須 | 秘密 |
|---|---|---|---|
| `DB_HOST` | DBのホスト名。証明書の名前と照らすため、IPアドレスではなくRDSのエンドポイントを渡す | 必須 | - |
| `DB_PORT` | DBのポート。既定は5432 | - | - |
| `DB_NAME` | DB名 | 必須 | - |
| `DB_USERNAME` | DBのユーザー名 | 必須 | - |
| `DB_PASSWORD` | DBのパスワード。Springが`${`から`}`までを別の値に置き換えるため、`$`を含めない | 必須 | 秘密 |
| `APP_JWT_SECRET` | アクセストークンの署名の鍵（base64で32バイト以上） | 必須 | 秘密 |
| `APP_INVITE_CODE` | 登録に要る、利用者に共通の招待コード（半角の英数字で16文字以上） | 必須 | 秘密 |
| `DB_SSL_ROOT_CERT` | DBの証明書を確かめるCAのファイル。既定は、イメージに入れた東京リージョンのRDSのCA | - | - |
| `APP_IMAGES_S3_BUCKET` | 画像用のS3のバケット名 | 画像をS3に保存するなら必須 | - |
| `APP_IMAGES_STORAGE` | 画像の保存先。既定は`s3`。`local`にするとコンテナの`/tmp/raisetimeline-images`に置き、作り直すと消えるため、手元での確認だけに使う | - | - |
| `AWS_REGION` | S3のバケットのリージョン。ECSが自動で渡す。既定は`ap-northeast-1` | - | - |

#### コンテナのイメージ

イメージは[backend/Dockerfile](../../backend/Dockerfile)で作ります。ビルドと確認の方法は[バックエンドのREADME](../../backend/README.md#本番のイメージのビルドと確認)にあります。

- Temurin 25のJREを使い、root以外のユーザーで動かす。書き込むのは`/tmp`だけ。
- ヒープの上限はメモリの70%（2GBなら約1.4GB）にする。4,000万画素の16ビットの透過PNGの展開と書き直しに、計算で約480MBを使うため。メモリが足りなくなったら終了し、ECSに作り直させる。
- 0.5 vCPUとメモリ2GBに制限したローカルのコンテナ（2026年12月29日、x86）では、4,000万画素の画像4枚の投稿を2件同時に受けても、メモリの最大は約1.6GBだった。
- 同じ条件で、起動に約45秒、4,000万画素の画像4枚（JPEGと16ビットのPNGが2枚ずつ）の投稿1件に約40秒かかった。
- 本番のFargate（ARM、2026年12月29日）では、起動に約24秒、同じ条件の投稿1件に24〜27秒、2件同時に38秒と47秒、1枚の取得に0.4秒以内だった。投稿の間もヘルスチェックは成功し続けた。APIと同じタスクの中から送った値。CloudFrontとALBを通すと、1件に27.9秒、2件同時に40.9秒と50.1秒だった（手元のMacから送り、送信の時間を含む）。
- 受け取った画像の一時ファイルは、リクエストが終わるとTomcatが消す。

## ログインの方式

アクセストークン（JWT）とリフレッシュトークンを使います（Issue #18でセッション方式から切り替え）。APIの認証はアクセストークンだけで行い、Cookieもセッションも使いません。

- アクセストークンはJWT（HS256）で、有効期限は5分。中身はユーザーのid（`sub`）とリフレッシュトークンの系列のid（`sid`）。画面はメモリに持ち、`Authorization: Bearer`ヘッダーで送る。ページを読み込み直したら、refreshで取り直す。
- 期限は猶予なしで判定する。期限切れ・署名の違い・HS256以外・中身の欠けは401にする。
- 署名の鍵は環境変数`APP_JWT_SECRET`（base64で32バイト以上）で渡し、リポジトリには書かない。ローカルで未設定なら起動ごとに乱数の鍵を作る（再起動するとアクセストークンは使えなくなるが、refreshで取り直せる）。本番では`app.jwt.require-secret`と`app.jwt.cookie-secure`がtrueで、鍵が未設定なら起動しない。
- リフレッシュトークンは32バイトの乱数で、Cookie（`refresh_token`）に`HttpOnly`・`SameSite=Strict`・`Path=/api/auth/refresh`・7日の`Max-Age`を付けて渡す。本番（HTTPS）では`Secure`も付ける。DBにはSHA-256のハッシュだけを保存する（[データベース設計書](database-design.md#ログイン状態の保存)）。
- refreshを呼ぶたびにリフレッシュトークンを作り直し、古いものは使用済みにする。期限は作り直した時点から7日で、使い続ける限り延びる（上限は設けていない）。
- 使用済みのリフレッシュトークンがもう一度来たら、盗まれたとみなして同じ系列をまとめて失効させる。同じトークンのrefreshが同時に2つ届いた場合も、遅れた方を再使用として扱うため、系列が失効してログインし直しになる。
- Cookieは同じブラウザのタブで共用するため、別のタブで別の人がログインすると、古いタブのrefreshにもその人のトークンが返る。画面はrefreshの応答の`user.id`を今の利用者と比べ、違えば送り直さずにログイン画面へ移す。
- ログアウトでは、Cookieがrefreshのパスにしか届かないため、アクセストークンの`sid`で系列を失効させ、Cookieを消す。期限切れのアクセストークンでも、署名が正しければログアウトできる。ほかの端末の系列は残る。
- アクセストークンの検証ではDBを見ないため、ログアウトや再使用の検知で系列を失効させても、発行済みのアクセストークンは期限（最長5分）まで使える。
- Cookieで認証しないため、CSRFトークンは使わない。Cookieを使うrefreshは、`SameSite=Strict`で別のサイトからの送信を防ぐ。このため画面とAPIは同じサイトに置く。
- パスワードはBCryptでハッシュにする。
- 登録は招待コードで限る。登録の回数は制限しないため、推測できないよう16文字以上を求める。
- ログインの失敗が続いたメールアドレスは、パスワードを照合せずに断る（[ログインのルール](functional-specification.md#ログインf-02)）。回数はDBに置き、APIを再起動しても、タスクを増やしても続ける（[データベース設計書](database-design.md#ログインの試行回数の保存)）。
- XSS対策として、APIの応答に`Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`と`Referrer-Policy: no-referrer`を付ける。`X-Content-Type-Options: nosniff`・`X-Frame-Options: DENY`・`Cache-Control: no-store`などはSpring Securityの既定で付く。本番の画面（HTML）を返す側のCSPは[本番の入口と画面の配信](#本番の入口と画面の配信)にある。
- `<img>`はAuthorizationヘッダーを付けられないため、画面は`/api/images/{id}`をJavaScriptでアクセストークンを付けて取り、Blobから作ったURL（`URL.createObjectURL`）を`<img>`に渡す。投稿カードと拡大表示（MDL-03）は同じURLを使い、投稿カードが画面から外れたら解放する。このため、画面を返す側のCSPの`img-src`に`blob:`を含める。
- 投稿カードの画像は、画像の枠が画面に入る（手前200pxまで近づく）まで取らない。JavaScriptで取るため`<img>`の`loading="lazy"`は効かず、枠を`IntersectionObserver`で監視して、入ったらその投稿の画像をまとめて取る。200px手前から取るのは、スクロールで空の枠を見せないためで、枠の中の画像のボタンは`aspect-ratio`で高さを持つため、取る前でも入ったかを正しく判定できる。一度取ったら監視をやめ、スクロールで外れても取り直さない。詳細画面（SCR-04）の投稿も同じ部品のため同じ扱いで、先頭にあるためすぐに取る。`IntersectionObserver`が無いブラウザでは、すぐに取る。
- 期限切れ・失効したリフレッシュトークンの行を消す仕組みはまだ無い。

## 画像の保存

- 保存と取得の処理をインターフェースに分け、ローカルではディレクトリに保存する。ディレクトリはGitの対象外にする。
- 本番ではAmazon S3に保存する。どちらに保存するかは`app.images.storage`（`local`か`s3`）で決まり、ほかの値なら起動しない。
- S3の認証情報はAWS SDKの標準の探し方に任せ、ECSではタスクロールを使う。アクセスキーを渡す設定は無い。必要な権限は、オブジェクトの`s3:GetObject`・`s3:PutObject`・`s3:DeleteObject`と、バケットの`s3:ListBucket`。
- S3に画像が無い（`NoSuchKey`）ときだけ404を返す。権限の誤り、バケット名の誤り、接続の失敗は500にして、原因をERRORのログに残す。投稿の削除で画像を消せなかったときは、ローカルと同じくWARNのログを残し、削除は成功にする。
- 起動時にはS3につながるかを確かめない。S3の障害で、投稿の閲覧まで止めないため。
- 画像は`/api/images/{id}`から返し、ログインしているかを毎回確かめる。保存先のURLは画面に渡さない。
- 受け取った画像は、先に寸法だけを読んで画素数を確かめてから展開し、向きを直して保存し直す。これで付加情報が消える（色の情報のICCプロファイルも消える）。JPEGは品質0.9で保存する。メモリの使い過ぎを防ぐため、展開から保存し直すまではアプリ全体で同時に1枚だけにする。
- 保存先のファイル名はUUIDで作り、利用者のファイル名は使わない。ローカルの保存先は`app.images.local-dir`（既定は`backend/data/images`）。
- 返すときは`Content-Type`をDBの値にし、`X-Content-Type-Options: nosniff`を付ける。

## API仕様書

springdocが、起動中のAPIのコントローラーから仕様書を作ります。ローカルでは`http://127.0.0.1:8082/swagger-ui.html`でSwagger UIを、`/v3/api-docs`（JSON）・`/v3/api-docs.yaml`で仕様書を開けます。

- 簡単に保つため、コントローラーやDTOに仕様書のためのアノテーション（`@Operation`・`@Tag`など）を付けません。説明の文は出ず、パス・パラメーター・要求と応答の形だけが出ます。各APIの意味は下の一覧を正本にします。
- 題名と、アクセストークンの付け方（Bearer）だけを`OpenApiConfig`のBeanで足します。ログインしていなくても使えるパス（`SecurityConfig.PUBLIC_PATHS`）は、同じ一覧を使って仕様書でも鍵を付けません。Swagger UIの「Authorize」にアクセストークンを入れると、「Try it out」で送る要求に付きます。
- 仕様書とSwagger UIのパスはログインしていなくても開け、アクセストークンを読みません。Swagger UIは自分のオリジンのスクリプトとインラインの書式を使うため、このパスだけCSPを`default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'`に緩めます。APIのCSPは変えません。
- エラーの共通の形（[エラーの応答](#エラーの応答)）は、仕様書には出ません。
- ローカル用です。本番では`springdoc.api-docs.enabled`と`springdoc.swagger-ui.enabled`が`false`で、開くと404になります。

## APIの一覧

`/api/auth/signup`・`/api/auth/login`・`/api/auth/refresh`・`/api/auth/logout`のほかは、アクセストークンが必要です。

| メソッドとパス | 内容 | 成功 | 機能 |
|---|---|---|---|
| `POST /api/auth/signup` | 登録してログインする | 201 | F-01 |
| `POST /api/auth/login` | ログインする | 200 | F-02 |
| `POST /api/auth/refresh` | リフレッシュトークンのCookieで、アクセストークンとリフレッシュトークンを作り直す | 200 | F-02 |
| `POST /api/auth/logout` | ログアウトする。アクセストークン（期限切れでもよい）を付けて送る | 204 | F-03 |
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
| `DELETE /api/users/{handle}/follow` | フォローを解除し、今の状態と相手のフォロワーの数を返す。自分が相手なら400を返す | 200 | F-15 |
| `GET /api/users/{handle}/following?before={id}` | フォロー中の人を、フォローした日時の新しい順に20人返す。`before`は省略できる | 200 | F-16 |
| `GET /api/users/{handle}/followers?before={id}` | フォロワーを、フォローされた日時の新しい順に20人返す。`before`は省略できる | 200 | F-16 |

ログインのAPIの項目は次のとおりです。登録・ログイン・refreshの応答は同じ形で、リフレッシュトークンは本文に入れずCookieで返します。

| API | リクエストの項目 | 応答の項目 |
|---|---|---|
| `POST /api/auth/signup` | `email`、`password`、`handle`、`displayName`、`inviteCode`（ローカルで招待コードが未設定なら省略できる） | `accessToken`、`tokenType`（`Bearer`）、`expiresIn`（秒）、`user`（`id`、`email`、`handle`、`displayName`） |
| `POST /api/auth/login` | `email`、`password` | 同上 |
| `POST /api/auth/refresh` | -（Cookieの`refresh_token`） | 同上 |
| `GET /api/auth/me` | - | `id`、`email`、`handle`、`displayName` |

登録では、ほかの項目の形、招待コード、登録済みかの順に確かめ、誤りがあればそこで止めます。招待コードの誤りは400で、`errors`の`field`に`inviteCode`、理由に「招待コードを入力してください」か「招待コードが違います」を返します。登録済みの409は、`errors`の`field`に`email`か`handle`（両方なら両方）を返します。ログインの失敗は、メールアドレスとパスワードのどちらが違っても同じ401です。失敗が続いて断ったログインは429で、`message`に「ログインの失敗が続いたため、しばらくログインできません。15分ほどたってからもう一度お試しください」、`errors`に空の配列を返します。ログインのリクエストを400にするのは、項目が空か欠けている場合と、メールアドレスが254文字を超えるかNUL（U+0000）を含む場合だけです。refreshで使えないリフレッシュトークン（無い、知らない値、期限切れ、使用済み、失効済み）は401で、Cookieを消します。アクセストークンが無いか正しくない`POST /api/auth/logout`も401です。`/api`の存在しないパスは、アクセストークンが無ければ404より先に401になります。

一覧は、項目の配列と、続きがあるかを返します。投稿には、投稿した人の表示名とユーザーID、いいねの数、自分がいいねしたか、コメントの数を含めます。

### 投稿のAPI

| API | リクエストの項目 | 応答の項目 |
|---|---|---|
| `POST /api/posts` | `multipart/form-data`の部品`body`（本文）と、ファイルの部品`images`（画像、送った順に並べる）。ほかの部品と、ファイルでない`images`は400。ファイルを選ばなかったときにブラウザが送る、ファイル名が空で中身の無い`images`は無視する | 投稿 |
| `GET /api/images/{id}` | - | 画像の本体 |
| `GET /api/posts/{id}` | - | 投稿 |
| `GET /api/posts` | `scope`（省略か`following`。それ以外は400）、`before`（投稿のid） | `items`（投稿の配列）、`hasMore`（続きがあるか） |

投稿の項目は、`id`、`body`、`createdAt`（UTCのISO-8601）、`author`（`handle`、`displayName`）、`likeCount`、`liked`（自分がいいねしたか）、`commentCount`、`images`です。`images`は画像の`id`・`width`・`height`（向きを直した後の寸法）の配列で、並び順に並び、画像が無ければ空です。画像の本体は`/api/images/{id}`で取ります。一覧では、表示する投稿の画像を1回の問い合わせでまとめて取ります。

画像は1枚ずつ、種類を中身の先頭のバイトで決め（JPEG・PNG以外は400）、寸法だけを読んで4,000万画素を超えれば展開せずに400、読めなければ400にします。画素データの途中で切れたJPEGは、ImageIOが残りを埋めて読めてしまうため、読み込みの警告で見分けて400にします。CMYKのJPEGは、ImageIOが読めるもの（Adobeの印が付いたものを確認済み）は受け付けてRGBのJPEGに書き直し、読めないものは400です。1枚でも誤りがあれば投稿全体を保存しません。本文の誤りは画像を読む前に400にします。保存したファイルは、DBへの書き込みに失敗したら消します。DBに情報があるのにファイルが無い画像は404です。

### いいね・コメントのAPI

| API | リクエストの項目 | 応答の項目 |
|---|---|---|
| `PUT`・`DELETE /api/posts/{id}/like` | - | `liked`、`likeCount` |
| `GET /api/posts/{id}/comments` | `after`（コメントのid） | `items`（コメントの配列）、`hasMore` |
| `POST /api/posts/{id}/comments` | JSONの`body` | コメント |

コメントの項目は`id`、`body`、`createdAt`、`author`（`handle`、`displayName`）です。本文の規則は投稿と同じです。いいねは付いているときに付けても、付いていないときに外しても200で今の状態を返します。投稿が無ければ、いいね・コメントのどのAPIも404です。いいねを付けるときやコメントを作るときに投稿の削除が確定前なら、確定を待ってから見直し、消えていれば404にします。コメントの削除は本人のものだけで、ほかの人のものは403、無ければ404です。コメントの作成・削除の応答に数は含めず、画面が表示中の数を増減します。

一覧はidの大きい順に並べ、`before`より小さいidの投稿を返します。続きを読む間に投稿が増えても減っても、同じ投稿を2回返したり飛ばしたりしません。ただし、ほぼ同時に保存された投稿は、idの順と保存が終わった順が入れ替わることがあり、続きを読んだ後に保存が終わった小さいidの投稿は、読み込み直すまで出ません。

画面は60秒ごとに`before`を付けない一覧を読み、これまでに読んだ一覧の最大のidより大きいidの、ほかの人の投稿があれば「新しい投稿があります」を出します（[機能仕様書](functional-specification.md#タイムラインの表示f-04)）。「フォロー中」のタブでは`scope=following`で確かめます。自分の投稿は画面が先頭に足すため、案内には数えません。足した投稿のidは比べる基準にも含めず、その前に投稿されたほかの人の投稿を見落とさないようにします。確かめに失敗したときは何も出さず、次の60秒後にもう一度確かめます。アクセストークンの期限切れは、ほかのAPIと同じくrefreshで取り直します。新しい投稿の確かめのためだけのAPIは作らず、WebSocketなどでサーバーから知らせる仕組みも使いません。利用者が多いと知らせと表示が絶えず増え、読みにくくなるためです。

本文は、改行をLFにそろえ、前後の空白と改行を取り除いてから数えます。文字のNUL（U+0000）はDBに保存できないため400にします。見える文字が1つも無い本文も400です。どの文字を見えないとみなすかは、APIの`VisibleText`と画面の`frontend/src/lib/text.ts`に同じ表で持ちます。投稿の削除は本人の投稿だけを1文で消し、消せなければ、投稿があれば403、無ければ404を返します。

### ユーザーのAPI

| API | リクエストの項目 | 応答の項目 |
|---|---|---|
| `GET /api/users/{handle}`、`PUT /api/users/me` | `PUT`はJSONの`displayName`、`bio`（省略すると空） | プロフィール |
| `GET /api/users/{handle}/posts` | `before`（投稿のid） | `items`（投稿の配列）、`hasMore` |
| `GET /api/users` | `handlePrefix`、`after`（ユーザーID） | `items`（`handle`、`displayName`、`bio`、`following`）、`hasMore` |
| `PUT`・`DELETE /api/users/{handle}/follow` | - | `following`、`followerCount`（相手のフォロワーの数） |
| `GET /api/users/{handle}/following`・`followers` | `before`（`followId`） | `items`（`followId`、`handle`、`displayName`、`bio`、`following`）、`hasMore` |

プロフィールの項目は`handle`、`displayName`、`bio`、`createdAt`（登録日時）、`postCount`、`followingCount`、`followerCount`、`following`です。`following`は見る人がその人をフォローしているかで、自分自身はいつも`false`です。どの応答にもメールアドレスと内部の`id`を含めません。フォローの一覧の`followId`は`follows`の`id`で、続きを取るときの`before`に渡します。

表示名と自己紹介は、前後の空白と改行を取り除いてから確かめます。NUL（U+0000）は400です。ユーザー検索の`handlePrefix`は、前後の空白と先頭の`@`を1つ取り除き、英大文字を小文字に直した後で、半角の英数字と`_`の1〜15文字でなければ400です（省略も400）。`after`もユーザーIDの形でなければ400です。完全一致の人は、先頭が一致する人の中でユーザーIDが最も小さいため、ユーザーIDの順で先頭に出ます。該当する人がいなければ空の一覧を返します。

フォローは、フォロー中の相手へのフォローも、フォローしていない相手の解除も200で今の状態を返します。自分が相手なら、フォローも解除も400です。相手がいなければ404です。存在しないユーザーのプロフィール・投稿・フォローの一覧も404です。

### エラーの応答

| 状態コード | 場面 |
|---|---|
| 400 | 入力がルールに合わない。項目ごとの理由を返す |
| 401 | アクセストークンが無い・期限切れ・正しくない、使えないリフレッシュトークン、ログインの失敗 |
| 403 | ほかの人の投稿・コメントの削除 |
| 404 | 対象の投稿・コメント・画像・ユーザーが無い |
| 409 | メールアドレスかユーザーIDが登録済み。どちらの項目かを返す |
| 413 | 画像が1枚5MBを超える、リクエスト全体が上限を超える、またはJSONの本文が上限を超える |
| 429 | 同じメールアドレスのログインの失敗が続いたため、しばらく断っている |
| 500 | サーバーの異常。内部の詳細は返さない |

リクエスト全体の上限は25MBとします。5MBの画像4枚と本文を送れる大きさです。Tomcatのこの上限はJSONには効かないため、JSONの本文は別に16KB（16,384バイト）までとし、超えたら`message`に「送信した内容が大きすぎます」を返します。280文字のコメントは、すべての文字をエスケープして送っても約3.4KBです。長さを知らせない送り方（chunked）でも、読んだ量が上限を超えた所で断ります。

## ローカルのポート

| 場所 | ポート |
|---|---|
| 画面（Vite） | 127.0.0.1:5175 |
| API（Spring Boot） | 127.0.0.1:8082 |
| DB（PostgreSQL） | 127.0.0.1:5433 |

RaiseTechの前の課題のアプリ（5173・8080・5432と、5174・8081・3306）と同時に動かせる番号です。PostgreSQLの標準の5432は前の課題が使っているため、5433にします。
