# AWSの操作

AWSとTerraformを操作するときの決まり。使うサービスと設定は[技術構成書の本番の構成](../docs/technical-architecture.md#本番の構成)が正本。`infra/bootstrap`のstateのバケットと予算の通知、`infra/terraform`のネットワーク、RDS、画像用のS3、ECR、秘密の値、内部ALB、ECS Fargate、画面用のS3、CloudFrontのコードがある。`infra/terraform`の分は、使わない間は`destroy`されている。

## 決まっていること

| 項目 | 決定 |
|---|---|
| 本番の置き場所 | AWSの東京リージョン（`ap-northeast-1`）。CloudFront、S3、内部ALB、ECS Fargate、RDSを使い、EC2は使わない |
| プロファイル名 | `raisetimeline` |
| リソース名の接頭辞 | `raisetech-raisetimeline` |
| Terraformの作業場所 | `infra/terraform` |
| stateの保存先 | 専用のS3バケット。版を残し、`use_lockfile`で同時の変更を防ぐ |
| stateのバケットを作る場所 | `infra/bootstrap`。`infra/terraform`を`destroy`してもstateの置き場所が消えないように分ける。この構成自体のstateは手元に置き、コミットしない |
| 動かす時間 | 確認や発表のときだけ。使わない間は`infra/terraform`のリソースをデータも含めてすべて`destroy`する（[使わない間の`destroy`](#使わない間のdestroy)） |
| 予算の通知 | AWS Budgetsで、アカウント全体の費用が月5ドルを超えたらメールで知らせる。`destroy`のし忘れに気付くために置く。通知だけで、リソースは自動で消えない。`destroy`で消えないよう`infra/bootstrap`で作る |
| Terraformの品質の確認 | [check-terraform-quality](../.claude/skills/check-terraform-quality/SKILL.md)スキルで確かめる |
| 配置・起動・停止のスクリプト | 前の課題のものはEC2用のため移さず、Fargateに合わせて新しく作る。まだ作っていない |

予算の通知先のメールアドレスとAWSアカウントのIDは、リポジトリの文書とコードに書かない。

## リソースを作り始める条件

次をすべて満たすまで、S3を含むAWSのリソースの作成・変更・削除と`terraform apply` / `destroy`は行わない。

- 上の決定がmainにマージされている
- 作るリソースを対象範囲に含むIssueがあり、オーナーからその作業を依頼されている
- オーナーがプロファイル`raisetimeline`を手元に用意している

インターネットへの公開（CloudFrontの作成）は、これに加えて[公開の条件](../docs/requirements.md#公開の条件)を満たしてから行う。

## 初回の準備

`infra/bootstrap`を先に作り、できたバケットを`infra/terraform`のstateの置き場所にする。`terraform.tfvars`と`backend.hcl`はコミットされない。クロは`*.tfvars`を読み書きしないため、1はオーナーが行う。

1. 2つの構成の`terraform.tfvars.example`を同じ場所の`terraform.tfvars`へコピーし、アカウントIDを書く。`infra/bootstrap`には予算の通知先のメールアドレスも書く。
2. `terraform -chdir=infra/bootstrap init`を実行し、`plan`の内容を報告してから`apply`する（`apply`は確認になる）。
3. `infra/terraform/backend.hcl.example`を`backend.hcl`へコピーし、2の出力の`tfstate_bucket`の値を書く。
4. `terraform -chdir=infra/terraform init -backend-config=backend.hcl`を実行する（確認になる）。

`infra/bootstrap`のstateは手元にしか無い。失ったときは、作り直さずに`terraform import`で取り込む。

## 使わない間のdestroy

- 対象は`infra/terraform`だけにする。`infra/bootstrap`（stateのバケットと予算の通知）は残す。
- 登録したユーザー、投稿、コメント、画像はすべて消え、次に作ったときは空の状態から始まる。スナップショットや画像の控えは残さない。
- 作り直すと`cloudfront.net`のURLが変わる。URLは作った後に配る。
- 作り直した後は、APIのイメージと画面を配置し直す。
- オーナーに依頼された作業の中で実行する。実行の前に消えるものを報告し、返事を待たずに進める。
- 終わったら、`infra/terraform`のstateにリソースが残っていないことを確かめる。残ると費用がかかり続けるため。
- CloudFrontを含めた`destroy`はまだ試していない。VPCオリジンのためにAWSが作るセキュリティグループとネットワークインターフェースが残り、VPCの削除が止まることがないかを確かめる。

## リソースを変更するとき

- 作成・変更・削除はTerraformで行う。
- `apply`の前に、`plan`の内容（作成・変更・削除されるもの、置き換え〈replace〉の有無）と月額費用の目安をオーナーに報告する。削除や置き換えを含むときは、消えるデータも書く。報告したら、返事を待たずに進める。練習用の環境で、消えて困るデータを置かないため。
- 依頼された作業から想定できない削除や置き換え、前の課題のリソースが`plan`に含まれるときは、実行せずにオーナーに聞く。計画の中身はフックで判定できず、確認プロンプトが出ないため。
- 前の課題のプロファイル（`eventcal`・`taskmanager`）とリソースは使わない・変更しない。

確認プロンプトの出方は次のとおり。

| 操作 | 扱い |
|---|---|
| `terraform -chdir=infra/terraform apply`と`destroy`（`-auto-approve`などを付けた形も含む） | 確認なし |
| `infra/terraform`の外にある計画ファイルを渡す`apply` | 確認。計画ファイルは、作った場所の構成とstateを使うため |
| `infra/bootstrap`など、ほかの場所での`apply`と`destroy` | 確認 |
| `-chdir`の無い`apply`と`destroy` | 確認 |
| `-target`の指定 | 確認 |

次の操作は、内容と理由を示してオーナーに確認してから行う。

- `-target`の指定
- `terraform state rm` / `import` / `force-unlock`
- backend（stateの保存先）の変更
- IAMユーザーやアクセスキーの作成
- Terraform以外で作られたリソースの削除

## APIのイメージの配置

`infra/terraform`の`plan`と`apply`には、動かすイメージのタグを`-var api_image_tag=<タグ>`で渡す。最後に指定したタグは`terraform -chdir=infra/terraform output api_image_tag`で分かる。起動に失敗して前の版に戻ったときは、動いているタグと違う。`destroy`には要らない。

1. コミット済みのコードから、リポジトリのルートでビルドする。タグは同じ名前で上書きできないため、コミットの短いSHAにする。
   `docker buildx build --platform linux/arm64 --provenance=false -t <ECRのURL>:<タグ> --load backend`
2. ECRにログインする。このコマンドは認証情報を扱うためクロには禁止で、オーナーが自分の端末で実行する。有効な時間は12時間。
   `aws ecr get-login-password --profile raisetimeline --region ap-northeast-1 | docker login --username AWS --password-stdin "$(terraform -chdir=infra/terraform output -raw ecr_repository_url | cut -d/ -f1)"`
3. `docker push <ECRのURL>:<タグ>`でpushする。
4. `terraform -chdir=infra/terraform apply -var api_image_tag=<タグ>`で、タスクを入れ替える。

`destroy`の後はECRも消えているため、次の順で作り直す。最初の`apply`は、イメージが無いためECSのサービスで失敗する見込みで、この順はまだ試していない。

1. これからpushするタグを渡して、上の4を実行する。ECRなどが作られ、ECSのサービスで失敗する。
2. 上の1から4を順に実行する。
3. [画面の配置](#画面の配置)を行う。

招待コードを確かめない古い版（`4dbaa97`より前）のタグを渡さない。誰でも登録できる状態で公開されるため。`apply`の後は、次の2つを確かめてからURLを配る。

- `aws ecs describe-services`の`taskDefinition`が指すタスク定義の`image`が、渡したタグになっている。
- 配るURLの`/api/auth/signup`へ、招待コードの無い架空の登録を送ると400になり、`errors`に`inviteCode`が入る。

## 画面の配置

ビルドした画面を、画面用のS3のバケットに置く。`infra/terraform`の`apply`の後に、リポジトリのルートで行う。バケット名は`terraform -chdir=infra/terraform output frontend_bucket`、利用者に配るURLは`output app_url`で分かる。どちらもIssue・PRに貼らない。

1. `npm run build --prefix frontend`でビルドする。依存が入っていなければ、先に`npm ci --prefix frontend`を実行する。
2. `aws s3 cp frontend/dist/assets s3://<バケット名>/assets --recursive --cache-control "public, max-age=31536000, immutable" --profile raisetimeline`で、名前に中身のハッシュが入るファイルを置く。
3. `aws s3 cp frontend/dist/index.html s3://<バケット名>/index.html --cache-control no-cache --profile raisetimeline`で、入口のHTMLを置く。

`index.html`は最後に置く。先に置くと、まだ無いファイルを読みに行って画面が開かないため。`index.html`はほぼキャッシュされないため、CloudFrontのキャッシュの削除は要らない。前の版の`assets/`は消さずに残す。前の画面を開いている人のため。

## 秘密の値

DBのパスワード、トークンの署名の鍵、招待コードは、`infra/terraform/secrets.tf`が乱数で作り、SSM Parameter Storeに置く。stateと計画ファイルには残らない。人が値を見るのは[招待コード](#招待コード)だけで、ほかの2つは見る必要も無い。

- 値を変えるときは、`secrets.tf`の`db_password_version`、`jwt_secret_version`、`invite_code_version`のうち、変えるものを1つ上げて`apply`する。DBのパスワードは、SSMとRDSの両方が同時に変わる。
- DBのパスワードを変える`apply`がRDSの変更で失敗したら、版をもう1つ上げてやり直す。同じ版のままでは、RDSに送り直されないことがあるため。RDSを残したままSSMのパラメータだけを作り直したときも、値がずれるため版を上げる。
- 変えた後は、`apply`に`-replace=aws_ecs_task_definition.api`を付けてECSのタスクを作り直す。動いているタスクは、起動したときの値を使い続けるため。
- 確認は`aws ssm describe-parameters`で行い、`--with-decryption`を付けて値を読むコマンド（`get-parameter`、`get-parameters-by-path`など）は使わない。
- `apply`と`plan`の出力には、画像用のバケット名とECRのURLにアカウントIDが出る。Issue・PRに貼るときは伏せる。

### 招待コード

登録する人に配る、全員に共通の値。オーナーが値を見て、相手に直接伝える。クロは値を読まない。

1. オーナーがAWSのコンソールで、東京リージョンのSystems Managerの「パラメータストア」を開く。
2. `/raisetech-raisetimeline/invite-code`を選び、復号化した値を表示する。
3. 値を相手に伝える。Issue・PR・リポジトリ・クロとのチャットには書かない。

知らない人に広まったら、[秘密の値](#秘密の値)の手順で`invite_code_version`を上げ、ECSのタスクを作り直してから、新しい値を配り直す。タスクを作り直すまでは、前の値で登録できる。登録済みの人は、値を変えてもそのまま使える。`destroy`して作り直したときも、値が変わる。

## 認証情報

次を読まない・表示しない。

- `~/.aws/`配下、`*.tfvars`、`*.tfstate`、計画ファイル（`tfplan`・`*.tfplan`）
- `AWS_SECRET_ACCESS_KEY`などの環境変数
- `terraform output -raw` / `-json`、`terraform show -json`、`terraform state pull`、`terraform console`で出る秘密の値

`*.tfvars`に秘密を書かない。オーナーにアクセスキーやパスワードをチャットへ貼るよう求めない。
