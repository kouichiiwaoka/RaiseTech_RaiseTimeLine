# AWSの操作

AWSとTerraformを操作するときの決まり。使うサービスと設定は[技術構成書の本番の構成](../docs/technical-architecture.md#本番の構成)が正本。詳しい手順は、未決定の項目を決めてから足す。

## 決まっていること・決まっていないこと

| 項目 | 状態 |
|---|---|
| 画像の保存先 | Amazon S3に決定 |
| 本番の置き場所 | AWSの東京リージョンに決定。CloudFront、S3、内部ALB、ECS Fargate、RDSを使い、EC2は使わない |
| リソースを作り始めてよいか | まだ不可。下の未決定の項目を決めてから |
| プロファイル名 | 未決定 |
| リソース名の接頭辞 | 未決定 |
| Terraformの作業場所 | 未決定 |

未決定の項目を決めて本書に書くまで、S3を含むAWSのリソースの作成・変更・削除と`terraform apply` / `destroy`は行わない。

## リソースを変更するとき

- 作成・変更・削除はTerraformで行う。
- `apply`の前に、`plan`の内容（作成・変更・削除されるもの、置き換え〈replace〉の有無）と月額費用の目安をオーナーに報告する。追加と変更だけなら、報告してそのまま進めてよい。
- 削除や置き換えを含む場合は、消えるデータを明記し、チャットでオーナーの了承を得てから`apply`する。計画の中身はフックで判定できず、確認プロンプトが出ないため。
- 前の課題のプロファイル（`eventcal`・`taskmanager`）とリソースは使わない・変更しない。

確認プロンプトの出方は次のとおり。

| 操作 | 扱い |
|---|---|
| `-chdir`付きの`apply`（計画ファイルの有無によらない） | 確認なし |
| `-chdir`の無い`apply` | 確認 |
| `-destroy`・`-auto-approve`・`-replace`・`-target`を付けた`apply` | 確認 |
| `destroy` | 確認 |

次の操作は、内容と理由を示してオーナーに確認してから行う。

- `-target`の指定
- `terraform state rm` / `import` / `force-unlock`
- backend（stateの保存先）の変更
- IAMユーザーやアクセスキーの作成
- Terraform以外で作られたリソースの削除

## 認証情報

次を読まない・表示しない。

- `~/.aws/`配下、`*.tfvars`、`*.tfstate`、計画ファイル（`tfplan`・`*.tfplan`）
- `AWS_SECRET_ACCESS_KEY`などの環境変数
- `terraform output -raw` / `-json`、`terraform show -json`、`terraform state pull`、`terraform console`で出る秘密の値

`*.tfvars`に秘密を書かない。オーナーにアクセスキーやパスワードをチャットへ貼るよう求めない。
