# RaiseTimeLine

短い文章と画像を投稿し、いいねやコメントをやり取りするタイムライン形式のアプリです。プロフィール画面でその人の投稿をまとめて見られ、気になる人を検索してフォローできるようにします。RaiseTechの課題として、学習のために作ります。

今は設計書と開発のルール、画面の流れを確かめる[モック](mock/README.md)と、API（[backend](backend/README.md)）の土台と登録・ログイン・ログアウト、文章と画像の投稿とタイムライン、いいね・コメント、プロフィール・ユーザー検索・フォロー、画面（[frontend](frontend/README.md)）の登録・ログイン、タイムライン（文章と画像の投稿と削除、いいね、画像の拡大）、投稿の詳細（いいね、コメントの投稿と削除）、プロフィール（フォロー、プロフィールの編集）、ユーザー検索、フォローの一覧があります。React、Spring Boot、PostgreSQLで作ります。

## ローカルでの起動

ローカルでのAPIとDBの起動・停止、テストの方法は[backend/README.md](backend/README.md)、画面の起動とテスト、画面・API・DBをつないだE2Eテストは[frontend/README.md](frontend/README.md)にあります。本番はAWSにあり、確認や発表のときだけ動かします（[本番の構成](docs/technical-architecture.md#本番の構成)、[デプロイ手順](docs/deployment.md)）。

## 設計書

| 文書 | 内容 |
|---|---|
| [要件定義書](docs/requirements.md) | 目的、利用者、作る機能と作らない機能 |
| [機能仕様書](docs/functional-specification.md) | 機能一覧、入力のルール、機能ごとの動き |
| [画面設計書](docs/screen-design.md) | 画面一覧、画面遷移、表示する項目と文言 |
| [データベース設計書](docs/database-design.md) | ER図、テーブル定義、データの扱い方 |
| [技術構成書](docs/technical-architecture.md) | 使う技術、全体の構造、APIの一覧 |
| [デプロイ手順](docs/deployment.md) | 本番を作る、更新する、前の版に戻す、消すときの手順 |
| [監視運用設計書](docs/monitoring-design.md) | 監視する項目と異常の条件、ログの設計と読み方、異常が起きたときの流れ |
| [受入条件](docs/acceptance-criteria.md) | 初期版が満たすべき条件 |
| [テスト計画書](docs/test-plan.md) | テストの範囲、方針、種類と環境、取り入れていない手法 |
| [テスト項目書](docs/testing/test-cases.md) | 受入条件ごとの確認項目、期待結果、対応する自動テスト、手動で行う総合テストの手順 |
| [バックエンドのテストの層と重なり](docs/testing/backend-test-matrix.md) | どの層のテストが何を確かめているか |
| [フロントエンドのテストの層と重なり](docs/testing/frontend-test-matrix.md) | 画面・フォーム・部品・フックのどのテストが何を確かめているか |

## 開発のルール

| 文書 | 内容 |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Claude Codeで作業するときの実行ルール |
| [operations/git-workflow.md](operations/git-workflow.md) | Issue・ブランチ・コミット・PRの決まり |
| [operations/documentation-rules.md](operations/documentation-rules.md) | 文書の置き場所と書き方 |
| [operations/testing-rules.md](operations/testing-rules.md) | テストの計画・実行・報告の決まり |
| [operations/claude-code-environment.md](operations/claude-code-environment.md) | Claude Codeの規則・フック・設定の置き場所と、スクリプトの登録手順 |
| [operations/aws-operations.md](operations/aws-operations.md) | AWSとTerraformを操作するときの決まり |
| [operations/improvement-log.md](operations/improvement-log.md) | 作業の進め方の改善案 |
