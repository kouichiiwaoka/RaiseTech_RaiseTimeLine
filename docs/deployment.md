# デプロイ手順

本番を作る、更新する、前の版に戻す、異常を確かめる、消すときの手順です。本番の構成は[技術構成書](design/technical-architecture.md#本番の構成)、操作してよい条件、秘密の値、初回の準備は[AWSの操作](../operations/aws-operations.md)にあります。

本番は確認や発表のときだけ作り、使い終わったらデータも含めてすべて消します。動かしている間は1時間に約0.09ドルかかります。

本書の「オーナー」はこのリポジトリの持ち主、「クロ」は開発に使うAIのClaude Codeを指します。

## 本番の手順の前に

コマンドはすべてリポジトリのルートで実行します。次がそろっていることを確かめます。

- Git、Docker Desktop、AWS CLI、Java、Node.js、Terraform、Trivy、jqが入っている。Terraformの版は`infra/terraform/versions.tf`、Node.jsの版は[技術構成書](design/technical-architecture.md)に合わせる
- AWSのプロファイル`raisetimeline`があり、[初回の準備](../operations/aws-operations.md#初回の準備)が済んでいる
- Docker Desktopが動いている
- 手元が最新のmainで、未コミットの変更が無い。`terraform`は手元のファイルを使うため、古いままだと本番の構成が古くなる
  ```bash
  git switch main
  git pull --ff-only origin main
  git status
  ```
- ライブラリに重大か高の脆弱性が無い。上の状態で次を実行し、「すべて検査しました」と出ることを確かめる。失敗したら、[依存ライブラリの検査](../operations/testing-rules.md#依存ライブラリの検査)に従う
  ```bash
  scripts/check-dependencies.sh
  ```

配置できるのは`origin/main`に入ったコミットだけです。

以下の`<タグ>`は、配置するコミットのSHAの先頭7桁です。最新のmainなら、次で分かります。

```bash
git rev-parse --short=7 origin/main
```

| 使うもの | すること |
|---|---|
| `scripts/push-api-image.sh <コミット>` | APIのイメージをビルドし、ECRにpushする。本番はまだ変わらない |
| `terraform -chdir=infra/terraform apply` | AWSのリソースと、動かすAPIの版を変える |
| `scripts/deploy-frontend.sh <コミット>` | 画面をビルドし、S3に置く。すぐに本番へ反映される |
| `scripts/check-production.sh` | 本番が期待どおりに動いているかを確かめる |

`apply`と`destroy`は、変わるものを見てから進めるため、スクリプトに入れていません。`apply`は変更の一覧を出して止まるので、内容を読んで`yes`と入力します。クロが実行するときは、先に`plan`の内容を報告します。

コマンドの出力には、アカウントIDとURLが出ることがあります。Issue・PRに貼るときは伏せます。

### ECRへのログイン

イメージをpushする前に行います。12時間有効です。認証情報を扱うため、クロは実行せず、オーナーが自分の端末で実行します。本番を作る前でも実行できます。

```bash
aws ecr get-login-password --profile raisetimeline --region ap-northeast-1 | docker login --username AWS --password-stdin "$(aws sts get-caller-identity --profile raisetimeline --query Account --output text).dkr.ecr.ap-northeast-1.amazonaws.com"
```

`Login Succeeded`と出れば終わりです。

## 本番を作る

何も無い状態から作ります。`apply`を2回に分けるのは、イメージを置くECRができる前に、APIを起動できないためです。

1. APIを0個にして、全体を作る。10分から20分ほどかかる。
   ```bash
   terraform -chdir=infra/terraform apply -var api_image_tag=<タグ> -var api_desired_count=0
   ```
2. [ECRにログイン](#ecrへのログイン)し、同じタグのコミットのイメージをpushする。
   ```bash
   scripts/push-api-image.sh <タグ>
   ```
3. APIを起動する。変更は、ECSのサービスの1件だけになる。それまで異常だったアラーム`api-health`は、起動してから数分で正常になる。
   ```bash
   terraform -chdir=infra/terraform apply -var api_image_tag=<タグ>
   ```
4. 画面を置く。
   ```bash
   scripts/deploy-frontend.sh <タグ>
   ```
5. 確かめる。すべて`OK`になるまで、URLを配らない。
   ```bash
   scripts/check-production.sh
   ```
6. URLを表示し、[招待コード](../operations/aws-operations.md#招待コード)と一緒に、使う人へ直接伝える。どちらも作り直すたびに変わる。
   ```bash
   terraform -chdir=infra/terraform output app_url
   ```

## APIを更新する

画面も変わるときは、APIを先に更新します。新しい画面が、まだ無いAPIを呼ばないようにするためです。

1. 今のタグを控える。前の版に戻すときに使う。
   ```bash
   terraform -chdir=infra/terraform output api_image_tag
   ```
2. [ECRにログイン](#ecrへのログイン)し、イメージをpushする。
   ```bash
   scripts/push-api-image.sh <タグ>
   ```
3. 動かす版を変える。変更は、タスク定義の作り直しと、ECSのサービスの更新だけになる。
   ```bash
   terraform -chdir=infra/terraform apply -var api_image_tag=<タグ>
   ```
4. `scripts/check-production.sh`で確かめる。

新しい版が起動できないと、ECSが前の版に戻し、`apply`は失敗します。このとき`output api_image_tag`は動いている版と違う値になるため、`scripts/check-production.sh`が`NG`にします。前のタグで3を実行し直してから、原因を調べます。

## 画面を更新する

```bash
scripts/deploy-frontend.sh <タグ>
```

続けて`scripts/check-production.sh`で確かめ、「画面の版」が渡したタグと同じことを見ます。`index.html`を最後に置くため、途中で失敗しても、それまでの画面が動き続けます。ビルドに使った一時ディレクトリは消さずに残ります。

## 前の版に戻す

画面とAPIの両方を戻すときは、更新と逆に、画面を先に戻します。

- 画面：前の版のタグで`scripts/deploy-frontend.sh <前のタグ>`を実行する。
- API：前の版のイメージがECRにあることを確かめてから、前のタグで`apply`する。
  ```bash
  aws ecr describe-images --repository-name raisetech-raisetimeline-api --profile raisetimeline --region ap-northeast-1 --query 'sort_by(imageDetails, &imagePushedAt)[].imageTags' --output text
  terraform -chdir=infra/terraform apply -var api_image_tag=<前のタグ>
  ```

どちらも、終わったら`scripts/check-production.sh`で確かめます。

戻すときの注意は次のとおりです。

- 前の版のライブラリには、後の版で直した脆弱性が残っていることがある。`scripts/check-dependencies.sh`が調べるのは手元のファイルで、戻す版ではない。戻すのは一時的にし、直した版を早めに配置する。
- ECRに残るのは新しい5件だけ。無ければ`scripts/push-api-image.sh <前のタグ>`でpushし直す。
- DBは戻らない。新しい版が起動した時点でマイグレーションが済んでいて、控えも取っていないため。足したのがテーブルか、NULLを許すか既定値のある列だけなら、前の版もそのまま動く。それ以外のマイグレーションの後は、前の版に戻さず、直した版を配置する。
- 招待コードを確かめない`4dbaa97`より前のタグを`apply`に渡さない。誰でも登録できる状態で公開される。2つのスクリプトは断るが、`apply`は断らない。

## 本番の異常を確かめる

異常があっても通知は届きません。URLを配った後、使っている間、本番を消す前に、自分で見ます。アラームの意味と、最初に確かめることは[監視運用設計書](design/monitoring-design.md#監視項目)にあります。

画面で見るときは、AWSのコンソールで東京リージョンのCloudWatchを開き、「すべてのアラーム」を`raisetech-raisetimeline`で絞ります。アラームを開くと、値のグラフと履歴が出ます。

コマンドで見るときは次のとおりです。

- 今、異常のもの。何も出なければ無い。
  ```bash
  aws cloudwatch describe-alarms --profile raisetimeline --region ap-northeast-1 --alarm-name-prefix raisetech-raisetimeline- --state-value ALARM --query 'MetricAlarms[].[AlarmName,AlarmDescription]' --output text
  ```
- 異常になった履歴。多くのアラームは15分ほどで正常に戻るため、こちらも見る。
  ```bash
  aws cloudwatch describe-alarm-history --profile raisetimeline --region ap-northeast-1 --history-item-type StateUpdate --query "AlarmHistoryItems[?starts_with(AlarmName, 'raisetech-raisetimeline-') && contains(HistorySummary, 'to ALARM')].[Timestamp,AlarmName]" --output text
  ```

履歴には、本番を作る途中の`api-health`と、前に`destroy`した本番の分も出ることがあります。時刻を見て、今の本番を作り終えた後のものだけを調べます。

本番を作った直後は、判定が済むまで数分の間「データ不足」と出ます。

## 本番を消す

登録したユーザー、投稿、コメント、画像、ログ、イメージがすべて消え、元に戻せません。`infra/bootstrap`は消しません。

1. 消す。CloudFrontを止めるのに時間がかかり、全体で10分から20分ほどかかる。
   ```bash
   terraform -chdir=infra/terraform destroy
   ```
2. 何も出ないことを確かめる。残っていると費用がかかり続ける。
   ```bash
   terraform -chdir=infra/terraform state list
   ```

3. stateの外に残ったものが無いかを確かめる。どちらも、何も出ないか`None`ならよい。
   ```bash
   aws ec2 describe-vpcs --profile raisetimeline --region ap-northeast-1 --filters Name=tag:Project,Values=raisetech-raisetimeline --query 'Vpcs[].VpcId' --output text
   aws cloudfront list-distributions --profile raisetimeline --query "DistributionList.Items[?Origins.Items[?contains(DomainName, 'raisetech-raisetimeline')]].Id" --output text
   ```

CloudFrontのためにAWSが作ったネットワークインターフェースとセキュリティグループは、AWSが後から消します。それまでの数分は、サブネットの削除が進まないように見えますが、そのまま待ちます。

途中で止まったら、もう一度`destroy`を実行します。VPCやセキュリティグループの削除で止まり続けるときは、AWSが作ったネットワークインターフェースとセキュリティグループが残っていないかを、上で出たVPCのIDで調べます。ほかのVPCのものは前の課題のものなので触りません。

```bash
aws ec2 describe-network-interfaces --profile raisetimeline --region ap-northeast-1 --filters Name=vpc-id,Values=<VPCのID> --query 'NetworkInterfaces[].[NetworkInterfaceId,Description,Status]' --output text
aws ec2 describe-security-groups --profile raisetimeline --region ap-northeast-1 --filters Name=vpc-id,Values=<VPCのID> --query 'SecurityGroups[].[GroupId,GroupName]' --output text
```

## 本番のイメージの脆弱性

`scripts/push-api-image.sh`は、pushの後にECRの検査の件数を出します。

- ビルドのたびに、同じ版のまま作り直された元のイメージ（Temurin）を取り込む。
- 同じコミットのイメージは置き換えられない。修正だけを取り込みたいときも、新しいコミットが要る。
- Javaの版は、3か月ごと（1月、4月、7月、10月）の更新に合わせて`backend/Dockerfile`で上げる。
- 残ったものは受け入れる。使うときだけ動かし、入口をCloudFrontに限っているため。件数は、配置したIssueに記録する。
