---
name: check-terraform-quality
description: RaiseTimeLine（RaiseTech_RaiseTimeLine）のinfra/terraform/・infra/bootstrap/を変更したとき、またはTerraformのコードの点検を頼まれたときに、書式・文法・差分・Lint・セキュリティ・運用面を同じ基準で確かめる。他プロジェクトやアプリ本体だけの変更には適用しない。
---

# Terraformの品質を確かめる

先に[AWSの操作](../../../operations/aws-operations.md)を読む。構成と設定の正本は[技術構成書の本番の構成](../../../docs/design/technical-architecture.md#本番の構成)で、本書は点検の順序と合否の基準だけを決める。`apply`と`destroy`は本書の範囲外で、AWSの操作に従う。

## 秘密の扱い

- 読まないファイルと使わないコマンドは、AWSの操作の「認証情報」に従う。`plan`に`-out`を付けない。
- tflintは`terraform.tfvars`を自動で読む。Trivyは読まず、変数の値が無いまま検査を進める。
- `plan`の出力には、アカウントIDがバケット名などに出る。ツールの出力全文をIssue・PRに貼らず、件数と対象だけを書く。
- アカウントID、通知先のメールアドレス、CloudFrontの名前をIssue・PRに書かない。

## 静的な点検

リポジトリのルートで実行する。1、2、4、5は互いに依存しないため、同時に実行してよい。失敗した段があっても残りを続け、結果をまとめて報告する。

| No | 内容 | コマンド | 合格の基準 |
|---|---|---|---|
| 1 | 書式 | `terraform fmt -check -recursive infra` | 出力なし。`terraform.tfvars`だけなら合格とみなす |
| 2 | 文法 | `terraform -chdir=infra/terraform validate`、`terraform -chdir=infra/bootstrap validate` | どちらも`Success!` |
| 3 | 差分 | `terraform -chdir=infra/terraform plan -var api_image_tag=<タグ>`、`terraform -chdir=infra/bootstrap plan` | エラーなし。コードを変えていなければ`No changes`。変えた場合は、作成・変更・削除・置き換えの件数と対象が変更の意図と一致し、前の課題のリソースが含まれない |
| 4 | Lint | `tflint --format compact --chdir=infra/terraform`、`tflint --format compact --chdir=infra/bootstrap --config=../terraform/.tflint.hcl` | 指摘0件（終了コード0）、または全件の採否を記録済み |
| 5 | セキュリティ | `trivy config --quiet --skip-check-update --skip-dirs "**/.terraform" --format json --output <リポジトリの外>/trivy.json infra` | CRITICAL・HIGHは1件ずつ、MEDIUM以下は一覧にして、全件の採否を記録済み |
| 6 | 運用チェックリスト | 下の表 | 全項目に結果を記録済み |

- 3は、プロファイル`raisetimeline`とコミットしない設定ファイルが無いと実行できない。無いときは「未実施」と理由を書き、合格としない。
- 3のタグは、動かすAPIのイメージの版。無いと`plan`が止まり、今と違う値だとタスクの入れ替えが差分に出る。最後に指定した値は`terraform -chdir=infra/terraform output api_image_tag`で分かる。`destroy`済みで値が無いときは、仮の値でよい。
- `destroy`済みのときは、`infra/terraform`は全件が作成になる。変更・削除・置き換えが0件なら合格とする。
- `validate`では、AZのID、説明に使えない文字、規則の数の上限などの誤りは分からない。`plan`と`apply`で確かめる。
- `terraform init`が済んでいない、またはtflintのプラグインやTrivyの検査定義が無いときは、ダウンロードが要る。取得元と内容をオーナーに伝え、了承を得てから行う。

Trivyの結果は次で取り出す。

```bash
jq -r '.Results[]? | .Target as $t | .Misconfigurations[]? | [.Severity, .ID, $t, .CauseMetadata.StartLine, .Title] | @tsv' <リポジトリの外>/trivy.json
```

### 運用チェックリスト

| 項目 | 確かめること |
|---|---|
| 秘密 | `.tf`・`.example`・コメント・`output`に、パスワード、鍵、本物のアカウントIDとメールアドレスが無い |
| Git管理外 | `git check-ignore`に`infra/terraform/`と`infra/bootstrap/`からのパスを渡し、`terraform.tfvars`・`backend.hcl`・`terraform.tfstate`・`tfplan`・`.terraform`が除外されている。`git ls-files infra`に出ない |
| 計画ファイル | `tfplan`・`*.tfplan`が残っていない。残っていれば報告する |
| 通信の許可 | ALBの受信はCloudFrontのプレフィックスリストからの80番だけ、Fargateの受信はALBからの8082番だけ、RDSの受信はFargateからの5432番だけ。送信も`security_groups.tf`の意図と一致する |
| 作り直し | 変えると作り直しや停止になる属性（セキュリティグループの名前・説明など）を変えていない。`lifecycle`が意図どおり |
| `destroy` | `infra/terraform`のリソースはすべて`destroy`で消せる。`infra/bootstrap`のバケットには`prevent_destroy`が付いている |
| タグ | `default_tags`に`Project`・`ManagedBy`・`Repository`がある |
| 文書との整合 | `.tf`のコメント、変数の説明、技術構成書の構成と費用が、実際のコードと合っている |

## 指摘の採否

1件ずつ「直す」「受け入れる」「保留」に分け、理由を書く。リソースの設定を変える場合と抑制のコメントを書く場合は、先にオーナーに相談する。古くなったコメントの修正は相談せずに行い、報告する。

- 直したら、1から5をやり直す。
- 恒久的に受け入れるものは、該当箇所のすぐ上に理由と`# trivy:ignore:<ID>`または`# tflint-ignore: <ルール名>`を書く。1回限りの判断はIssueに残す。

## 実機確認

`apply`の後に、変えたものに関係する項目を`aws`の読み取りのコマンドで確かめる。どれも`--profile raisetimeline --region ap-northeast-1`を付ける。

| 対象 | 確かめること | コマンド |
|---|---|---|
| Fargate | 動いているタスクが1つ、`rolloutState`が`COMPLETED`、失敗したタスクが0件 | `aws ecs describe-services` |
| ALB | `Scheme`が`internal`、ターゲットが`healthy` | `aws elbv2 describe-load-balancers`、`aws elbv2 describe-target-health` |
| 通信の許可 | 受信の規則が、上の「通信の許可」のとおり。手元からタスクのパブリックIPの8082番につながらない | `aws ec2 describe-security-group-rules`、`nc -z -G 8 <IP> 8082` |
| RDS | 公開なし、暗号化あり。APIの起動のログで、Flywayのマイグレーションが成功している | `aws rds describe-db-instances`、`aws logs filter-log-events` |
| ログ | APIのログがJSONで出ていて、想定外のERRORが無い | `aws logs filter-log-events` |
| 監視 | アラームが[監視項目](../../../docs/design/monitoring-design.md#監視項目)のとおりにあり、状態が`OK`。ログの条件を変えたら、当たるログと当たらないログを渡して試す | `aws cloudwatch describe-alarms`、`aws logs test-metric-filter` |

最後に`plan`をもう一度実行し、差分が無いことを確かめる。

## 報告

Issueと作業報告に、対象（ブランチ、未コミットの変更の有無、ツールの版）、段ごとの結果、指摘と採否、未確認の項目と理由を残す。
