# RaiseTimeLine

短い文章と画像を投稿し、いいねやコメントをやり取りするタイムライン形式のWebアプリです。気になる人をユーザーIDで探してフォローし、その人たちの投稿だけを読むこともできます。

RaiseTechの課題として、Webアプリの設計、実装、テスト、AWSでの公開までを通して学ぶために作りました。画面はReact、APIはSpring Boot、DBはPostgreSQLです。[複数の人が同時に使うこと](#複数の人が同時に使うとき)を前提に作っています。

- [画面](#画面)
- [できること](#できること)
- [特に力を入れたこと](#特に力を入れたこと)
- [使っている技術と選んだ理由](#使っている技術と選んだ理由)
- [ローカルでの起動](#ローカルでの起動)
- [AWSの構成](#awsの構成)
- [AWSでの起動](#awsでの起動)
- [セキュリティ](#セキュリティ)
- [品質の確かめ方](#品質の確かめ方)
- [フォルダ構成](#フォルダ構成)
- [利用上の制限](#利用上の制限)
- [設計書と関連文書](#設計書と関連文書)

## 画面

画像と動画の利用者と投稿は、すべて架空のものです。

投稿、画像の拡大、いいね、コメント、ユーザー検索、フォローを続けて行う動画です（40秒、音声なし）。

https://github.com/user-attachments/assets/2f244a5b-ac15-42b6-b9ec-bc383cf43278

| タイムライン | 投稿の詳細 |
|---|---|
| <img src="docs/images/timeline.png" alt="タイムライン。上に投稿の入力欄、下に画像付きの投稿が新しい順に並ぶ" width="400"> | <img src="docs/images/post-detail.png" alt="投稿の詳細。画像付きの投稿の下に、コメントの入力欄と3件のコメントが並ぶ" width="400"> |
| 全員の投稿と、フォロー中の人の投稿を切り替えて読みます | 投稿へのコメントを古い順に読み、書き込みます |

| プロフィール | スマートフォンの幅 |
|---|---|
| <img src="docs/images/profile.png" alt="プロフィール。表示名、自己紹介、フォロー中とフォロワーの数の下に、その人の投稿が並ぶ" width="400"> | <img src="docs/images/timeline-mobile.png" alt="幅375pxのタイムライン。横スクロールなしで収まっている" width="300"> |
| 自己紹介、フォローの数、その人の投稿をまとめて見ます | 幅375pxでも、横スクロールなしで使えます |

## できること

| 機能 | 内容 |
|---|---|
| ログイン | 招待コードを使った登録、ログイン、ログアウト |
| タイムライン | 「全員」と「フォロー中」の切り替え、続きの読み込み、新しい投稿の案内 |
| 投稿 | 280文字までの文章と、4枚までの画像の投稿、自分の投稿の削除、画像の拡大 |
| いいね | 付け外しと、いいねの数の表示 |
| コメント | 280文字までのコメントの投稿と、自分のコメントの削除 |
| プロフィール | 表示名、自己紹介、投稿の一覧の表示と、自分のプロフィールの編集 |
| フォロー | フォローとその取り消し、フォロー中とフォロワーの一覧 |
| ユーザー検索 | ユーザーIDの先頭の文字での検索 |

表示回数の表示とリツイートは、作らないと決めた機能です。範囲の決め方は[要件定義書](docs/design/requirements.md)、細かい動きは[機能仕様書](docs/design/functional-specification.md)にあります。

### 複数の人が同時に使うとき

ほかの人の操作が重なっても、いいねやコメントの件数が実際の数とずれないように作っています。ほかの人の操作は、画面を読み込み直すか更新したときに反映します。いいねとフォローは、連打しても複数のタブから操作しても、1人1回だけ数えます。タイムラインを読んでいる途中でほかの人が投稿しても、続きに同じ投稿は重なりません。新しい投稿は、画面の上の案内で知らせます。

速さは、同時に20人が使う想定で目標を決め、AWSの本番で目標に収まることを確かめました。

決めた条件は[複数ユーザーの同時利用](docs/design/requirements.md#複数ユーザーの同時利用)と[想定する人数と速さ](docs/design/requirements.md#想定する人数と速さ)にあります。

## 特に力を入れたこと

### ログインの安全な作り

ログインを長く保つほど、トークンを盗まれたときの被害は大きくなります。そこで、APIに使うアクセストークンは5分で切れるようにし、ログインの継続は別のリフレッシュトークンに任せました。

リフレッシュトークンは使うたびに作り直します。使用済みのものがもう一度届いたら盗まれたとみなし、そのログインから続くトークンをまとめて使えなくします。JavaScriptからは読めないCookieで渡し、DBにはハッシュだけを保存します。

詳しくは[ログインの方式](docs/design/technical-architecture.md#ログインの方式)にあります。

### 種類の違うテストを重ねた品質の確認

1種類のテストで見つかる不具合は限られます。そこで、目的の違うテストを重ねました。

| 確かめたいこと | 方法 |
|---|---|
| 部品や処理が正しく動くか | 単体テストと結合テスト |
| 画面、API、DBをつないで使えるか | 本物のブラウザを動かすE2Eテスト |
| テスト自体が不具合を見つけられるか | 実装をわざと壊すミューテーションテスト |
| 複数の人が使っても遅くならないか | 20人の同時利用を想定した性能テスト |
| 決めた条件を満たしているか | AWSの本番での受け入れテスト |

単体、結合、E2Eのテストは、コードを変えるPRのたびに自動で動き、失敗するとマージできません。

特にこだわったのは、テスト自体の確認です。テストが通っていても、確かめ方が弱ければ不具合を見逃します。最初の測定では、壊しても失敗しないテストが画面に多く見つかり、画面ごとに分けて補いました（[#86](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/86)）。

性能は目標を先に決め、本番に約7分の負荷をかけて測りました。20人が操作を続けた5分間は、画像を除く読み取りの95%が30ミリ秒以内で、目標の1秒を大きく下回り、失敗は0件でした（2026年12月30日、[#143](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/143)）。

開発者以外の人によるコードレビューと、攻撃の形のリクエストを送る検査は行っていません。テストの方針と取り入れていない手法は[テスト計画書](docs/testing/test-plan.md)にあります。

### 人が決め、AIと作るチーム型の開発

開発にはClaude Codeを使いました。任せきりにせず、何を作るかと、できたものを良しとするかは人が決めています。

| 工程 | 人が決めたこと | AIに任せたこと |
|---|---|---|
| 要件と設計 | 作る機能と作らない機能、仕様 | 文書の下書き、仕様と実装の食い違い探し |
| 実装 | 作業の範囲と順番、マージの指示 | 計画、コードとテストの作成 |
| テスト | 完成の条件、不具合を直すか残すか | テスト項目の洗い出しと実行 |
| 性能 | 想定する人数と目標の速さ | 測定の仕組みの作成と結果の分析 |
| 受け入れ | 受入条件の合否 | 本番の画面の操作と結果の報告 |

AIに正しく伝えるため、発注者の立場で要件、設計、受入条件を先に文書にしました。文書は実装の指示になり、できたものを確かめる基準にもなります。

1人の開発でも、チームと同じ手順を守りました。作業をIssueに分け、ブランチで変更し、PRを通してmainに入れます。自動テストが失敗した変更は、自分でもマージできません。

詳しくは[要件定義書](docs/design/requirements.md)、[受入条件](docs/testing/acceptance-criteria.md)、[GitHubでの開発手順](operations/git-workflow.md)にあります。

## 使っている技術と選んだ理由

| 分類 | 技術 | 選んだ理由 |
|---|---|---|
| 画面 | React、TypeScript、Vite | 投稿カードやフォローのボタンを部品にして、複数の画面で使い回せる。型で誤りに早く気付ける |
| 画面の切り替え | React Router | 投稿の詳細やプロフィールを、URLで直接開ける |
| API | Java、Spring Boot | 長く修正が出る版を選べ、認証、DB、テストの部品がそろっている |
| ログインと権限 | Spring Security | パスワードのハッシュ化、JWTの検証、セキュリティヘッダーがそろっている |
| DB | PostgreSQL | いいねやフォローの重複を、DBの制約で防げる |
| DBの操作 | MyBatis | SQLをそのまま書けるため、続きの取得や件数の集計を索引に合わせて書きやすい |
| 表の変更 | Flyway | 表の変更をSQLファイルで順番に管理できる |
| APIのテスト | JUnit、Testcontainers | 本番と同じ種類のDBを使い捨てで立て、制約まで確かめられる |
| 画面のテスト | Vitest、React Testing Library | Viteの設定を共用でき、利用者の操作に近い形で確かめられる |
| E2Eテスト | Playwright | 本物のブラウザで、画面、API、DBをつないで確かめられる |
| 性能のテスト | k6 | 人数と操作の割合をコードで書け、基準を外れると失敗にできる |
| CI | GitHub Actions | コードと同じ場所で動き、結果をマージの条件にできる |
| インフラの管理 | Terraform | 同じ構成を何度でも作れ、使い終わったら残さず消せる |

使っている版と、ほかの道具は[技術構成書](docs/design/technical-architecture.md#採用する技術)にあります。

## ローカルでの起動

Java 25、Node.js 26、Docker Desktopが要ります。次の順に起動し、ブラウザで`http://127.0.0.1:5175/`を開きます。招待コードが無くても登録できます。

1. [DBとAPIの起動](backend/README.md#ローカルでの起動と停止)
2. [画面の起動](frontend/README.md#ローカルでの起動と停止)

止め方も、それぞれのリンク先にあります。

## AWSの構成

![AWSの構成。ブラウザはCloudFrontにつなぎ、画面はS3、APIは内部ALBを通してFargateのSpring Bootが返す。Spring BootがRDSと画像用のS3を使う](docs/diagrams/aws-architecture.drawio.svg)

1. 利用者のブラウザは、HTTPSでCloudFrontにつなぎます。
2. 画面のファイルは、CloudFrontが画面用のS3から返します。
3. `/api/`で始まるリクエストは、CloudFrontから内部ALBを通り、ECS Fargateで動くSpring Bootに届きます。
4. Spring Bootは、投稿などのデータをRDSに、画像を画像用のS3に保存します。画像を返すときも、ログインしているかを毎回確かめます。

| サービス | 選んだ理由 |
|---|---|
| CloudFront | 入口を1つにまとめ、独自ドメインが無くてもHTTPSで公開できる。画面とAPIが同じオリジンになり、CORSの設定も要らない |
| ECS Fargate | サーバー（EC2）の管理をせずに、コンテナを動かせる |
| 内部ALB | Fargateのタスクは作り直すたびにIPアドレスが変わるため、CloudFrontの接続先を固定する |
| RDS | ローカルと同じPostgreSQLを、暗号化とTLSを付けて使える |
| S3 | 画面と画像でバケットを分け、どちらも公開しない |
| SSM Parameter Store | DBのパスワードなどの秘密の値を、コードから離して渡せる |

インターネットからの入口はCloudFrontだけで、ロードバランサーとDBには外から直接つながりません。有料のNATゲートウェイは使わず、確認や発表のときだけ作って終わったら消すため、費用は動かしている間の1時間に約0.09ドルです。

ネットワークや各サービスの設定は[本番の構成](docs/design/technical-architecture.md#本番の構成)にあります。

## AWSでの起動

本番は確認や発表のときだけ作るため、いつも開けるURLはありません。作る流れは次のとおりです。

| 順 | すること | 使うもの |
|---|---|---|
| 1 | APIを0個にして、AWSのリソースをまとめて作る | `terraform apply` |
| 2 | APIのイメージをビルドし、ECRに置く | `scripts/push-api-image.sh` |
| 3 | APIを起動する | `terraform apply` |
| 4 | 画面をビルドし、S3に置く | `scripts/deploy-frontend.sh` |
| 5 | 本番が期待どおりに動いているかを確かめる | `scripts/check-production.sh` |
| 6 | URLと招待コードを、使う人に直接伝える | `terraform output` |

`apply`を2回に分けるのは、イメージを置くECRができる前には、APIを起動できないためです。

始める前に、AWSのアカウント、Docker Desktop、AWS CLI、Terraformなどの準備が要ります。初回だけは、Terraformの状態を置くS3と予算の通知も作ります（[初回の準備](operations/aws-operations.md#初回の準備)）。

使い終わったら`terraform destroy`で消します。登録したユーザー、投稿、画像も一緒に消え、元に戻せません。消し忘れに気付けるよう、費用が月5ドルを超えるとメールが届きます。

引数を含むコマンド、更新、前の版への戻し方、消した後の確認は[デプロイ手順](docs/deployment.md)にあります。

## セキュリティ

URLを配る前に、IPAの「安全なウェブサイトの作り方」のチェックリストで全項目を点検し、見つかった弱点は、直すか、理由を付けて受け入れるかを決めました（[#138](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/138)）。

| リスク | 抑え方 |
|---|---|
| トークンを盗まれる | アクセストークンは5分で切れ、画面のメモリだけに置く。リフレッシュトークンはJavaScriptから読めないCookieに入れ、使うたびに作り直す |
| パスワードが漏れる | BCryptでハッシュにして保存し、画面、応答、ログに出さない |
| パスワードを何度も試される | 同じメールアドレスで5回続けて失敗したら、15分の間ログインを断る |
| 知らない人に登録される | 登録に招待コードを求める |
| 他人の投稿やコメントを消される | 画面でボタンを隠すだけでなく、APIでも本人かを確かめる |
| 画像を直接開かれる | S3を公開せず、APIがログインを確かめてから返す |
| 写真から撮影場所が分かる | 保存する前に画像を書き直し、位置などの付加情報を消す |
| スクリプトを埋め込まれる（XSS） | 入力を文字として表示し、CSPで動かせるスクリプトを絞る |
| ほかのサイトから操作される（CSRF） | APIの認証にCookieを使わない。Cookieを使うトークンの更新は、ほかのサイトから送れないようにする（`SameSite=Strict`） |
| SQLを差し込まれる | 値はすべてパラメータで渡し、SQLの文字列に埋め込まない |
| 本番のDBやAPIに直接つながれる | DBはAPIから、APIは内部ALBから、内部ALBはCloudFrontからの通信だけを受ける |
| 秘密の値が漏れる | Terraformが乱数で作り、SSM Parameter Storeに暗号化して置く。リポジトリには書かない |
| ライブラリに脆弱性がある | PRのたびと、本番に配置する前に検査する |

次のリスクは残っています。使う人を招待した人に限り、必要なときだけ動かすため、受け入れています。

- ログアウトした後も、発行済みのアクセストークンは最長5分使えます。
- 他人のメールアドレスでログインの失敗を続けると、本人も15分の間ログインできません。
- WAFは付けていません。動いているアプリに攻撃の形のリクエストを送る検査（OWASP ZAPなど）もしていません。

## 品質の確かめ方

初期版が満たすべき条件を[受入条件](docs/testing/acceptance-criteria.md)に決め、条件ごとに確かめる方法を[テスト項目書](docs/testing/test-cases.md)で対応させました。

| 種類 | 確かめること | 道具 |
|---|---|---|
| 静的解析 | 誤りや脆弱性につながる書き方 | Oxlint、Checkstyle、SpotBugs（Find Security Bugs） |
| 単体テスト | 関数、部品、サービスなど、1つの部分の動き | JUnit、Vitest |
| 結合テスト（API） | リクエストからDBまでの動き。権限、入力の誤り、同時の操作も含む | JUnit、Testcontainers |
| 結合テスト（画面） | 操作から、APIの呼び出しと表示の変化まで | Vitest、React Testing Library |
| E2Eテスト | 画面、API、DBをつないだ主な流れ | Playwright |
| ミューテーションテスト | 実装が壊れたときに、テストが失敗するか | PIT、Stryker |
| 性能のテスト | 変更で遅くなっていないか、本番が想定する人数で目標の速さに収まるか | k6、Playwright |
| ライブラリの検査 | 本番で使うライブラリに、既知の脆弱性が無いか | Trivy、npm audit |
| 受け入れテスト | 本番の画面で、受入条件を満たすか | Google Chrome。操作の多くはClaude Codeが行い、合否は人が決めた |

コードを変えるPRでは、GitHub Actionsが静的解析、単体と結合のテスト、E2Eテストの全件を実行します。1つでも失敗すると、mainへマージできません。

本番で確かめた結果は次のとおりです（2026年12月30日、[#143](https://github.com/kouichiiwaoka/RaiseTech_RaiseTimeLine/issues/143)）。

- 受け入れテスト：受入条件をすべて合格と判断しました。画面だけで確かめられない条件は、自動テストの結果を根拠にしています。
- 性能：20人が同時に操作しても、読み取りと画像の無い書き込みの95%が1秒未満、ログインの95%が2秒未満という目標に収まりました。

テストの方針と、取り入れていない手法は[テスト計画書](docs/testing/test-plan.md)にあります。

## フォルダ構成

```text
.
├── frontend/          画面（React）
│   ├── src/           画面、部品、APIの呼び出し
│   ├── e2e/           E2Eテスト
│   └── readme-media/  このREADMEの画像と動画の撮影
├── backend/           API（Spring Boot）
│   └── src/           機能ごとのパッケージ、表の定義、テスト
├── infra/
│   ├── bootstrap/     Terraformの状態の置き場所と予算の通知
│   └── terraform/     本番のAWSのリソース
├── docker/            ローカルのDB
├── scripts/           起動、テスト、配置のスクリプト
├── perf/              性能のテスト
├── docs/              デプロイ手順、対応しない課題
│   ├── design/        設計書
│   ├── testing/       受入条件とテストの文書
│   ├── diagrams/      AWSの構成図
│   └── images/        このREADMEの画像
├── operations/        開発のルール
├── learning-notes/    学んだことのメモ、上級編用語テスト
├── prototype/         実装の前に作った画面の試作
├── .github/           CIとIssueのテンプレート
└── .claude/           Claude Codeの設定、フック、スキル
```

`frontend/`と`backend/`の中の構成は、[画面のREADME](frontend/README.md)と[バックエンドのREADME](backend/README.md)にあります。

## 利用上の制限

- 対象のブラウザは、Google Chromeの最新版です。
- 投稿とコメントは、後から編集できません。
- パスワードの再設定と退会はできません。
- 一覧でも写真を元の大きさのまま読み込むため、遅い回線では表示に10秒以上かかることがあります。
- 同じブラウザの2つのタブを同時に読み込むと、ログインし直しになることがあります。

ほかの制限は、[画面](frontend/README.md#利用上の制限)と[バックエンド](backend/README.md#利用上の制限)のREADMEにあります。見つかっているが直さないと決めた課題と、その理由は[対応しない課題](docs/known-issues.md)にまとめています。

## 設計書と関連文書

### 設計書

初めて読むときは、上から順に読むと全体をつかめます。

| 文書 | 内容 |
|---|---|
| [要件定義書](docs/design/requirements.md) | 目的、利用者、作る機能と作らない機能 |
| [機能仕様書](docs/design/functional-specification.md) | 機能一覧、入力のルール、機能ごとの動き |
| [画面設計書](docs/design/screen-design.md) | 画面一覧、画面遷移、表示する項目と文言 |
| [データベース設計書](docs/design/database-design.md) | ER図、テーブル定義、データの扱い方 |
| [技術構成書](docs/design/technical-architecture.md) | 使う技術、全体の構造、APIの一覧 |
| [監視運用設計書](docs/design/monitoring-design.md) | 監視する項目と異常の条件、ログの設計と読み方、異常が起きたときの流れ |

### 公開と課題の文書

| 文書 | 内容 |
|---|---|
| [デプロイ手順](docs/deployment.md) | 本番を作る、更新する、前の版に戻す、消すときの手順 |
| [対応しない課題](docs/known-issues.md) | 直さないと決めた課題の、起きる条件と理由 |

### テストの文書

| 文書 | 内容 |
|---|---|
| [受入条件](docs/testing/acceptance-criteria.md) | 初期版が満たすべき条件 |
| [テスト計画書](docs/testing/test-plan.md) | テストの範囲、方針、種類と環境、取り入れていない手法 |
| [テスト項目書](docs/testing/test-cases.md) | 受入条件ごとの確認項目、期待結果、対応する自動テスト、手動で行う総合テストの手順 |
| [バックエンドのテストの層と重なり](docs/testing/backend-test-matrix.md) | どの層のテストが何を確かめているか |
| [フロントエンドのテストの層と重なり](docs/testing/frontend-test-matrix.md) | 画面・フォーム・部品・フックのどのテストが何を確かめているか |
| [テスト運用ルール](operations/testing-rules.md) | テストの計画、実行、報告の決まり。[性能のテストの実行方法](operations/testing-rules.md#10-パフォーマンステスト)もここにある |

### 学習メモと画面の試作

| 文書 | 内容 |
|---|---|
| [認証の仕組み](learning-notes/authentication.md) | JWT、セッション、CSRF、XSSと、このアプリのログイン |
| [画面の描画方式](learning-notes/rendering-methods.md) | SPA、SSR、SSG、ISRの違い |
| [テストの考え方](learning-notes/testing.md) | 自動テストの種類と使い分け |
| [監視とログの仕組み](learning-notes/monitoring.md) | アプリの監視と運用の基本 |
| [AWS構成の確認ガイド](learning-notes/aws-console-guide.md) | Terraformで作った設定を、AWSの管理画面のどこで見られるか |
| [上級編用語テスト](learning-notes/test-questions.md) | RaiseTechの課題の問題と回答 |
| [画面の試作](prototype/README.md) | 実装の前にHTML、CSS、JavaScriptだけで作った画面と、その開き方 |

### 開発のルール

| 文書 | 内容 |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Claude Codeで作業するときの実行ルール |
| [operations/git-workflow.md](operations/git-workflow.md) | Issue・ブランチ・コミット・PRの決まり |
| [operations/documentation-rules.md](operations/documentation-rules.md) | 文書の置き場所と書き方 |
| [operations/testing-rules.md](operations/testing-rules.md) | テストの計画・実行・報告の決まり |
| [operations/claude-code-environment.md](operations/claude-code-environment.md) | Claude Codeの規則・フック・設定の置き場所と、スクリプトの登録手順 |
| [operations/aws-operations.md](operations/aws-operations.md) | AWSとTerraformを操作するときの決まり |
| [operations/improvement-log.md](operations/improvement-log.md) | 作業の進め方の改善案 |
