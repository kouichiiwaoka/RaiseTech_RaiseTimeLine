# AWS構成の確認ガイド（コンソールとTerraformの対応）

Terraformで作ったAWSの設定を、AWSコンソール（ブラウザの管理画面）のどこで見られるかを、インフラを初めて学ぶ人のためにまとめたメモです。`destroy`で消す前に、コードと実物を見比べるために使います。

構成の正本は[技術構成書の本番の構成](../docs/design/technical-architecture.md#本番の構成)、作成・配置・削除の手順は[デプロイ手順](../docs/deployment.md)です。本書と食い違ったら、そちらとTerraformのコードを正とします。

各章は同じ順で書いています。まず役割、次にTerraformのコードの抜粋、最後に「どの画面の、どの項目が、コードのどの行に当たるか」の表です。コードは要点だけを抜き出しているため、全文はリンク先のファイルで読んでください。

## 見る前の準備

1. AWSコンソールに、このアプリを作ったアカウントでログインします。
2. 右上のリージョンを「アジアパシフィック（東京）」にします。違うリージョンでは、作った物が表示されません。CloudFrontとIAMと請求の画面は全リージョン共通なので、「グローバル」と表示されていて問題ありません。
3. 上部の検索欄にサービス名（`VPC`、`ECS`など）を入れて画面を開きます。
4. 名前が`raisetech-raisetimeline`で始まる物を探します。

見るときに守ることは次のとおりです。

- 編集・削除・作成のボタンは押しません。画面で変えるとコードと実物がずれ、次の`apply`で戻されたり、思わぬ変更が起きたりします。
- パラメータストアの値は表示しません。設定の確認には名前と種類だけで足ります。招待コードを配るときの見方は[AWSの操作の「招待コード」](../operations/aws-operations.md#招待コード)にあります。
- 画面の写真を残すときは、アカウントID、バケット名、公開しているURLを隠します。

メニューやタブの名前は、AWSの改修や表示言語で変わることがあります。見つからないときは、表にある英語の名前や、近い意味の項目を探してください。

## 全体の図

![AWSの構成。ブラウザはCloudFrontにつなぎ、画面はS3、APIは内部ALBを通してFargateのSpring Bootが返す。Spring BootがRDSと画像用のS3を使う](../docs/diagrams/aws-architecture.drawio.svg)

通信の流れを文字で表すと、次のようになります。

```text
ブラウザ
  │ HTTPS
  ▼
CloudFront（ただ1つの入口）
  ├─ /api/* 以外 ──▶ S3（画面用）… Reactの画面のファイル
  │
  └─ /api/* ──▶ VPCオリジン（インターネットを通らない経路）
                   │ HTTP 80
   VPC 10.30.0.0/16│
   ┌───────────────▼──────────────────────────────┐
   │ プライベートサブネット：内部ALB               │
   │                  │ 8082                      │
   │ パブリックサブネット：Fargate（Spring Boot）   │
   │                  │ 5432        │ 443         │
   │ プライベートサブネット：RDS     │             │
   └────────────────────────────────┼─────────────┘
                                    ▼
             S3（画像用）、ECR、SSM、CloudWatch Logs
```

## コードとコンソールの対応の読み方

VPCを例にします。左がコード、右がコンソールでの見え方です。

```hcl
resource "aws_vpc" "main" {              # 種類はVPC、mainはコードの中だけの呼び名
  cidr_block           = local.vpc_cidr  # IPv4 CIDR：10.30.0.0/16
  enable_dns_support   = true            # DNS解決：有効
  enable_dns_hostnames = true            # DNSホスト名：有効
  tags = { Name = "${local.name_prefix}-vpc" }  # Name列：raisetech-raisetimeline-vpc
}
```

`main`のような呼び名は、コンソールには出ません。コンソールで探すときは、`Name`タグか`name`に書いた名前を使います。

| コードの書き方 | 意味 | コンソールでの見え方 |
|---|---|---|
| `resource "種類" "呼び名"` | AWSに物を1つ作る | リソースとして一覧に出る |
| `data "種類" "呼び名"` | すでにある物を調べて使う。作らない | AWSが用意した物として見える（管理ポリシーなど） |
| `local.name_prefix` | [locals.tf](../infra/terraform/locals.tf)に書いた共通の値 | `raisetech-raisetimeline`に置き換わる |
| `var.api_image_tag` | `apply`のときに外から渡す値 | 渡した値（イメージのタグ）に置き換わる |
| `aws_vpc.main.id` | ほかのリソースの値を参照する | `vpc-...`のようなIDに置き換わる |
| `for_each = local.subnets` | 一覧の数だけ同じ物を作る | サブネットが`az1`と`az4`の2つずつ並ぶ |
| `depends_on` | 作る順番を決める | どこにも表示されない |

### 共通のタグ

[providers.tf](../infra/terraform/providers.tf)の`default_tags`が、タグに対応したリソースへ同じ名札をまとめて付けます。

```hcl
default_tags {
  tags = {
    Project    = local.name_prefix
    ManagedBy  = "terraform"
    Repository = "RaiseTech_RaiseTimeLine"
  }
}
```

リソースの詳細画面の「タグ」で、この3つが見えます。`ManagedBy`が`terraform`なら、このコードで作った物だと判断できます。

### コマンドで見比べる

コンソールの項目がコードのどれに当たるか迷ったら、Terraformが記録している値を表示できます。リポジトリのルートで実行します。どちらも見るだけで、AWSは変わりません。

```bash
# 作った物の一覧
terraform -chdir=infra/terraform state list

# 1つを詳しく見る
terraform -chdir=infra/terraform state show aws_vpc.main
```

`state show`の出力にはアカウントIDが含まれることがあるため、そのままIssueやPRに貼りません。

## どの画面を見ればよいか（早見表）

| 知りたいこと | コンソールの画面 | Terraformのファイル | 本書の章 |
|---|---|---|---|
| ネットワークの区切り方 | VPC → お使いのVPC | [network.tf](../infra/terraform/network.tf) | [ネットワーク](#ネットワーク) |
| 誰から誰への通信を通すか | VPC → セキュリティグループ | [security_groups.tf](../infra/terraform/security_groups.tf) | [セキュリティグループ](#セキュリティグループ) |
| 入口のURL、画面とAPIの振り分け | CloudFront → ディストリビューション | [cloudfront.tf](../infra/terraform/cloudfront.tf) | [CloudFront](#cloudfront) |
| 画面のファイルの置き場 | S3 → `...-frontend-...` | [frontend.tf](../infra/terraform/frontend.tf) | [S3](#s3) |
| 投稿した画像の置き場 | S3 → `...-images-...` | [images.tf](../infra/terraform/images.tf) | [S3](#s3) |
| APIへの振り分けと生存確認 | EC2 → ロードバランサー、ターゲットグループ | [alb.tf](../infra/terraform/alb.tf) | [内部ALB](#内部alb) |
| APIが動いているか | ECS → クラスター | [ecs.tf](../infra/terraform/ecs.tf) | [ECS Fargate](#ecs-fargate) |
| APIのイメージ | ECR → リポジトリ | [ecr.tf](../infra/terraform/ecr.tf) | [ECR](#ecr) |
| APIのログ | CloudWatch → ロググループ | [ecs.tf](../infra/terraform/ecs.tf) | [CloudWatch Logs](#cloudwatch-logs) |
| 異常が起きていないか | CloudWatch → すべてのアラーム | [monitoring.tf](../infra/terraform/monitoring.tf) | [CloudWatchのアラーム](#cloudwatchのアラーム) |
| DB | RDS → データベース | [rds.tf](../infra/terraform/rds.tf) | [RDS](#rds) |
| APIに許している操作 | IAM → ロール | [iam.tf](../infra/terraform/iam.tf) | [IAMロール](#iamロール) |
| 秘密の値の置き場 | Systems Manager → パラメータストア | [secrets.tf](../infra/terraform/secrets.tf) | [秘密の値](#秘密の値) |
| 予算の通知とstateの置き場 | 請求とコスト管理 → 予算、S3 → `...-tfstate-...` | [infra/bootstrap/main.tf](../infra/bootstrap/main.tf) | [destroyしても残る物](#destroyしても残る物) |

## ネットワーク

VPCは、AWSの中に作る自分専用のネットワークです。それをサブネットに区切り、外とつながる場所（パブリック）と、つながらない場所（プライベート）に分けています。

パブリックかどうかは名前ではなく、ルートテーブルで決まります。インターネットゲートウェイ（IGW、VPCの出入口）への道があればパブリックです。

```hcl
# network.tf
locals {
  subnets = {
    az1 = { az_id = "apne1-az1", public_cidr = "10.30.1.0/24", private_cidr = "10.30.11.0/24" }
    az4 = { az_id = "apne1-az4", public_cidr = "10.30.2.0/24", private_cidr = "10.30.12.0/24" }
  }
}

resource "aws_route_table" "public" {
  route {
    cidr_block = "0.0.0.0/0"                      # すべての宛先は
    gateway_id = aws_internet_gateway.main.id     # IGWから外へ出る
  }
}

resource "aws_route_table" "private" {
  vpc_id = aws_vpc.main.id                        # routeが無い＝外への道が無い
}
```

最初に「VPC → お使いのVPC → `raisetech-raisetimeline-vpc`」の「リソースマップ」を開くのがおすすめです。サブネット、ルートテーブル、IGWのつながりが1枚の図で見えます。

| 見る画面 | 見る項目と値 | `network.tf`のコード |
|---|---|---|
| VPC → お使いのVPC → `raisetech-raisetimeline-vpc` | IPv4 CIDRが`10.30.0.0/16` | `aws_vpc.main`の`cidr_block` |
| 同じ画面の「詳細」 | DNS解決とDNSホスト名が有効 | `enable_dns_support`、`enable_dns_hostnames` |
| VPC → サブネット | `public-az1`、`public-az4`、`private-az1`、`private-az4`の4つ | `aws_subnet.public`と`aws_subnet.private`の`for_each` |
| サブネットの「詳細」 | アベイラビリティーゾーンIDが`apne1-az1`か`apne1-az4` | `availability_zone_id` |
| サブネットの「詳細」 | パブリックIPv4アドレスの自動割り当てが「いいえ」 | `map_public_ip_on_launch = false` |
| VPC → インターネットゲートウェイ → `raisetech-raisetimeline-igw` | 状態が`Attached` | `aws_internet_gateway.main`の`vpc_id` |
| VPC → ルートテーブル → `raisetech-raisetimeline-public-rt` →「ルート」 | `0.0.0.0/0`の宛先が`igw-...` | `aws_route_table.public`の`route` |
| 同じ「ルート」 | 送信先が`pl-...`、ターゲットが`vpce-...`の行 | `aws_vpc_endpoint.s3`の`route_table_ids` |
| 同じルートテーブルの「サブネットの関連付け」 | パブリックサブネット2つ | `aws_route_table_association.public` |
| VPC → ルートテーブル → `raisetech-raisetimeline-private-rt` →「ルート」 | `10.30.0.0/16`が`local`の1行だけ | `aws_route_table.private`に`route`が無い |
| VPC → エンドポイント → `raisetech-raisetimeline-s3` | タイプが`Gateway` | `vpc_endpoint_type = "Gateway"` |
| VPC → NATゲートウェイ | このアプリの物が1つも無い | コードにも無い。有料のため作っていない |

コードは`ap-northeast-1a`のような名前でなく、`apne1-az1`のようなIDでAZ（データセンターの区画）を指定しています。名前とIDの対応がアカウントごとに違うためです。サブネットの詳細には両方が表示されるので、自分のアカウントでの対応を確かめられます。

## セキュリティグループ

セキュリティグループは、サーバーやDBに付ける通信の許可リストです。書いていない通信は通りません。行きを許可すれば、返事は自動で通ります。

このアプリでは、CloudFront、ALB、Fargate、RDSの順に、隣からの通信だけを通します。許可する相手をIPアドレスではなく「このセキュリティグループが付いた物」と書けるのが要点です。Fargateのタスクは作り直すたびにIPアドレスが変わりますが、規則は変えずに済みます。

```hcl
# security_groups.tf
resource "aws_vpc_security_group_ingress_rule" "rds_from_api" {
  security_group_id            = aws_security_group.rds.id   # RDSに付ける規則
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
  referenced_security_group_id = aws_security_group.api.id   # 相手はFargate（API）だけ
}
```

`ingress`は受信で、コンソールでは「インバウンドルール」です。`egress`は送信で「アウトバウンドルール」です。画面は「VPC → セキュリティグループ」にあります。

| グループ | インバウンドルール | アウトバウンドルール | `security_groups.tf`のコード |
|---|---|---|---|
| `raisetech-raisetimeline-alb` | TCP 80、ソースが`pl-...`の1行 | TCP 8082、送信先が`api`のグループの1行 | `alb_from_cloudfront`、`alb_to_api` |
| `raisetech-raisetimeline-api` | TCP 8082、ソースが`alb`のグループの1行 | TCP 443が`0.0.0.0/0`、TCP 5432が`rds`のグループの2行 | `api_from_alb`、`api_https`、`api_to_rds` |
| `raisetech-raisetimeline-rds` | TCP 5432、ソースが`api`のグループの1行 | 無し | `rds_from_api` |
| `default`（`Name`は`raisetech-raisetimeline-default-unused`） | 無し | 無し | `aws_default_security_group.default` |

`pl-...`はプレフィックスリストで、CloudFrontがオリジンへつなぐときのIPアドレスをAWSがまとめた一覧です。中身は「VPC → マネージドプレフィックスリスト → `com.amazonaws.global.cloudfront.origin-facing`」の「エントリ」で見られます。コードでは作らずに調べて使うだけなので、`resource`でなく`data`で書いています。

インバウンドに`0.0.0.0/0`の行が1つも無いことを確かめてください。どのグループも、インターネットからの直接の通信を許していないと分かります。

## CloudFront

CloudFrontは、インターネットからのただ1つの入口です。URLのパスを見て、`/api/*`はAPIへ、それ以外は画面用のS3へ渡します。渡す先を「オリジン」、パスごとの扱いを「ビヘイビア」（動作）と呼びます。

```hcl
# cloudfront.tf
default_cache_behavior {                          # /api/* 以外（画面）
  target_origin_id       = local.frontend_origin_id
  viewer_protocol_policy = "redirect-to-https"
  allowed_methods        = ["GET", "HEAD"]
  cache_policy_id        = data.aws_cloudfront_cache_policy.optimized.id
}

ordered_cache_behavior {                          # API
  path_pattern           = "/api/*"
  target_origin_id       = local.api_origin_id
  viewer_protocol_policy = "https-only"
  cache_policy_id        = data.aws_cloudfront_cache_policy.disabled.id
}
```

ディストリビューションは「CloudFront → ディストリビューション」にあり、説明が`raisetech-raisetimeline`の物です。

| 見る画面 | 見る項目と値 | `cloudfront.tf`のコード |
|---|---|---|
| ディストリビューション →「一般」 | ディストリビューションドメイン名が`xxxx.cloudfront.net` | 書いていない。AWSが決め、`outputs.tf`の`app_url`で取り出す |
| 同じ画面の「設定」 | 料金クラスが北米・欧州・アジアなどを含む2番目の区分 | `price_class = "PriceClass_200"` |
| 同じ画面の「設定」 | デフォルトルートオブジェクトが`index.html` | `default_root_object` |
| 「オリジン」 | `frontend`と`api`の2行 | `origin`のブロック2つ |
| 「オリジン」→ `frontend` | オリジンアクセスが`raisetech-raisetimeline-frontend` | `origin_access_control_id` |
| 「オリジン」→ `api` | VPCオリジンを使い、応答のタイムアウトが60秒 | `vpc_origin_config`の`origin_read_timeout` |
| 「ビヘイビア」 | `/api/*`と「デフォルト（*）」の2行 | `ordered_cache_behavior`、`default_cache_behavior` |
| `/api/*`のビヘイビア | キャッシュポリシーが`CachingDisabled`、オリジンリクエストポリシーが`AllViewer` | `cache_policy_id`、`origin_request_policy_id` |
| `/api/*`のビヘイビア | 許可された方法に`POST`、`PUT`、`DELETE`などが入っている | `allowed_methods` |
| デフォルトのビヘイビア | キャッシュポリシーが`CachingOptimized`、HTTPはHTTPSへ転送 | `cache_policy_id`、`viewer_protocol_policy` |
| デフォルトのビヘイビアの「関数の関連付け」 | ビューワーリクエストに`rewrite-spa-url`の関数 | `function_association` |
| 「エラーページ」 | 何も無い | `custom_error_response`を書いていない。APIの403と404までHTMLに変わるのを避けるため |

APIのキャッシュを止めているのは、人によって応答が違うためです。残しておくと、別の人の応答を返すおそれがあります。

CloudFrontの左のメニューには、ディストリビューションから使われる部品があります。

| 見る画面 | 見る項目と値 | Terraformのコード |
|---|---|---|
| CloudFront → VPCオリジン → `raisetech-raisetimeline-api` | オリジンのARNが内部ALB、プロトコルがHTTPのみ、ポートが80 | `cloudfront.tf`の`aws_cloudfront_vpc_origin.api` |
| CloudFront → 関数 → `raisetech-raisetimeline-rewrite-spa-url` | 発行済みのコードが、リポジトリのファイルと同じ | `cloudfront.tf`の`aws_cloudfront_function`と、[rewrite-spa-url.js](../infra/terraform/functions/rewrite-spa-url.js) |
| CloudFront → ポリシー →「レスポンスヘッダー」→ `raisetech-raisetimeline-frontend` | CSP、HSTS、`X-Frame-Options`が`DENY`など | `cloudfront.tf`の`aws_cloudfront_response_headers_policy.frontend` |
| CloudFront → オリジンアクセス → `raisetech-raisetimeline-frontend` | 署名の動作が、常に署名する設定 | `frontend.tf`の`aws_cloudfront_origin_access_control.frontend` |

関数は、`/posts/1`のような画面のURLを直接開いたときに`index.html`を返すための物です。S3に`posts/1`というファイルは無く、画面の切り替えはブラウザの中のReactが行うため、入口のHTMLを返す必要があります。

レスポンスヘッダーは、コンソールのほかにブラウザでも確かめられます。アプリを開いて開発者ツールの「Network」で最初のHTMLを選ぶと、`content-security-policy`などが応答のヘッダーに入っています。

## S3

S3はファイルの置き場です。このアプリは、画面用と画像用でバケット（入れ物）を分けています。どちらも公開せず、読める相手を1つに絞っています。

| バケット | 入っている物 | 読める相手 | 絞っている場所 |
|---|---|---|---|
| `raisetech-raisetimeline-frontend-...` | ビルドした画面（`index.html`、`assets/`） | このアプリのCloudFrontだけ | バケットポリシー（`frontend.tf`） |
| `raisetech-raisetimeline-images-...` | 投稿の画像 | APIのタスクロールだけ | IAMロール（`iam.tf`） |

```hcl
# frontend.tf：画面用バケットのポリシーの条件
condition {
  test     = "StringEquals"
  variable = "aws:SourceArn"
  values   = [aws_cloudfront_distribution.main.arn]   # このディストリビューションだけ
}
```

| 見る画面 | 見る項目と値 | Terraformのコード |
|---|---|---|
| 各バケット →「アクセス許可」 | 「パブリックアクセスをすべてブロック」がオン | `aws_s3_bucket_public_access_block`の4行の`true` |
| 各バケット →「アクセス許可」→ オブジェクト所有者 | バケット所有者の強制（ACLが無効） | `object_ownership = "BucketOwnerEnforced"` |
| 画面用 →「アクセス許可」→ バケットポリシー | `cloudfront.amazonaws.com`に`s3:GetObject`だけを許可 | `aws_iam_policy_document.frontend_bucket` |
| 画像用 →「アクセス許可」→ バケットポリシー | 何も無い | コードにも無い。同じアカウントのロールの側で許可している |
| 各バケット →「プロパティ」→ デフォルトの暗号化 | SSE-S3 | `sse_algorithm = "AES256"` |
| 各バケット →「プロパティ」→ バケットのバージョニング | 有効になっていない | `aws_s3_bucket_versioning`を書いていない |

S3の設定は、コードでは`aws_s3_bucket`とは別の`resource`に分かれています。コンソールでは1つのバケットの画面にまとまって見えるため、行き来して読むと対応が分かります。

バケットの中のファイルは、Terraformでは管理していません。画面のファイルは`aws s3 cp`で置き、画像はAPIが置くためです。

## 内部ALB

ALB（ロードバランサー）は、CloudFrontから受けた通信をFargateのタスクへ渡します。Fargateのタスクは作り直すたびにIPアドレスが変わるため、間に動かない受付を置いています。「内部」は、インターネットからは接続できないという意味です。

```hcl
# alb.tf
resource "aws_lb" "api" {
  internal = true                 # スキーム：Internal
}

resource "aws_lb_target_group" "api" {
  port        = 8082
  target_type = "ip"              # FargateはIPアドレスで登録する
  health_check {
    path     = "/api/health"      # 15秒ごとに、ここへ確認に行く
    matcher  = "200"
    interval = 15
  }
}
```

ALBの画面は、VPCではなくEC2の左のメニューにあります。

| 見る画面 | 見る項目と値 | `alb.tf`のコード |
|---|---|---|
| EC2 → ロードバランサー → `raisetech-raisetimeline-alb` | スキームが`Internal`（内部） | `internal = true` |
| 同じ画面の「ネットワークマッピング」 | プライベートサブネット2つ | `subnets` |
| 同じ画面の「セキュリティ」 | `raisetech-raisetimeline-alb`のグループだけ | `security_groups` |
| 同じ画面の「リスナーとルール」 | HTTP:80で受けて、ターゲットグループへ転送 | `aws_lb_listener.http`の`port`、`default_action` |
| 同じ画面の「リソースマップ」 | リスナー、ターゲットグループ、タスクが線でつながる | 3つの`resource`の参照の関係 |
| EC2 → ターゲットグループ → `raisetech-raisetimeline-api` →「ターゲット」 | ポート8082のIPアドレスが1つあり、状態が`Healthy` | 書いていない。ECSがタスクを自動で登録する |
| 同じ画面の「ヘルスチェック」 | パスが`/api/health`、間隔15秒、成功コード200 | `health_check` |

ターゲットのIPアドレスは、ECSのタスクのプライベートIPと同じです。両方の画面を開くと、ALBがどのタスクへ渡しているかを確かめられます。

## ECS Fargate

ECSはコンテナを動かす仕組みで、Fargateを使うとサーバー（EC2）を自分で管理せずに済みます。言葉の関係は次のとおりです。

| 言葉 | たとえ | 役割 |
|---|---|---|
| クラスター | 作業場 | サービスを入れるまとまり |
| タスク定義 | 設計図 | イメージ、CPU、メモリ、渡す値を書く。変えるたびに版（リビジョン）の番号が増える |
| サービス | 現場監督 | タスクを決めた数だけ動かし続ける。落ちたら作り直す |
| タスク | 働いている人 | 設計図から起動した実物のコンテナ |

```hcl
# ecs.tf
resource "aws_ecs_task_definition" "api" {
  cpu    = 512                                   # 0.5 vCPU
  memory = 2048                                  # 2GB
  container_definitions = jsonencode([{
    image       = "${aws_ecr_repository.api.repository_url}:${var.api_image_tag}"
    environment = [{ name = "DB_HOST", value = aws_db_instance.main.address }]           # 見えてよい値
    secrets     = [{ name = "DB_PASSWORD", valueFrom = aws_ssm_parameter.db_password.arn }]  # 秘密の値の置き場
  }])
}

resource "aws_ecs_service" "api" {
  desired_count = var.api_desired_count          # 既定は1。タスクを1つ動かし続ける
}
```

| 見る画面 | 見る項目と値 | `ecs.tf`のコード |
|---|---|---|
| ECS → クラスター → `raisetech-raisetimeline` | サービス`api`がある | `aws_ecs_cluster.main`、`aws_ecs_service.api` |
| サービス`api`の概要 | 必要なタスクが1、実行中が1 | `desired_count`（既定は1） |
| サービス`api`のネットワークの設定 | サブネットがパブリックの2つ、グループが`raisetech-raisetimeline-api`、パブリックIPの割り当てがオン | `network_configuration` |
| サービス`api`のデプロイの設定 | サーキットブレーカーとロールバックが有効 | `deployment_circuit_breaker` |
| サービス`api` →「タスク」→ 動いているタスク | パブリックIPとプライベートIPが付いている | `assign_public_ip = true` |
| ECS → タスク定義 → `raisetech-raisetimeline-api` → 最新のリビジョン | CPUが0.5 vCPU、メモリが2GB、`Linux/ARM64` | `cpu`、`memory`、`runtime_platform` |
| 同じ画面の「タスクロール」「タスク実行ロール」 | `...-ecs-task`と`...-ecs-execution` | `task_role_arn`、`execution_role_arn` |
| 同じ画面の「JSON」 | `image`、`portMappings`、`environment`、`secrets`、`logConfiguration` | `container_definitions` |

タスク定義の「JSON」は、`container_definitions`とほぼ同じ形で表示されるため、コードとの見比べに最も向いた画面です。`environment`には値がそのまま見えますが、`secrets`にはパラメータストアの場所しか出ません。DBのパスワードを`environment`に書くと、この画面を見られる人全員に知られてしまうため、分けています。

タスクにパブリックIPが付いているのは、ECRなどへ出ていくためです。外から入る通信は[セキュリティグループ](#セキュリティグループ)がALBからの8082番だけに絞っているため、このIPアドレスをブラウザで開いてもつながりません。

## ECR

ECRは、APIのコンテナのイメージ（実行に要る物をまとめた箱）の置き場です。

```hcl
# ecr.tf
resource "aws_ecr_repository" "api" {
  image_tag_mutability = "IMMUTABLE"             # 同じタグで上書きできない
  image_scanning_configuration { scan_on_push = true }
}
```

| 見る画面 | 見る項目と値 | `ecr.tf`のコード |
|---|---|---|
| ECR → プライベートリポジトリ → `raisetech-raisetimeline-api` | イメージのタグが、コミットの短いSHA | 書いていない。`docker push`で置いた物 |
| リポジトリの一覧か設定 | タグのイミュータビリティが有効 | `image_tag_mutability = "IMMUTABLE"` |
| 同じ画面 | プッシュ時にスキャンする設定 | `scan_on_push = true` |
| リポジトリ → ライフサイクルポリシー | 5件を超えた古いイメージを消す規則 | `aws_ecr_lifecycle_policy.api` |

ここにあるタグと、ECSのタスク定義の`image`の末尾を見比べると、どのコミットのAPIが動いているかが分かります。

## CloudWatch Logs

APIが出したログの保存先です。コードは`ecs.tf`にあります。

```hcl
# ecs.tf
resource "aws_cloudwatch_log_group" "api" {
  name              = "/${local.name_prefix}/api"
  retention_in_days = 7
}
```

| 見る画面 | 見る項目と値 | `ecs.tf`のコード |
|---|---|---|
| CloudWatch → ロググループ → `/raisetech-raisetimeline/api` | 保持期間が7日（1週間） | `retention_in_days = 7` |
| ロググループ →「ログストリーム」 | `api/api/<タスクのID>`の名前が並ぶ | `awslogs-stream-prefix`とコンテナの名前 |
| ログストリームを開く | Spring Bootの起動のログなど | `logConfiguration` |

ログストリームはタスクごとに分かれます。名前の末尾がECSのタスクのIDと同じなので、今動いているタスクのログを選べます。ログの読み方は[監視とログの仕組み](monitoring.md)にあります。

## CloudWatchのアラーム

アラームは、測った値が決めた条件に当たったら「アラーム状態」に変わる警告灯です。ログの件数を数えるものは、「メトリクスフィルター」が当たるログを1件ずつ数え、その合計をアラームが見ます。コードは`monitoring.tf`にあります。

| 見る画面 | 見る項目と値 | `monitoring.tf`のコード |
|---|---|---|
| CloudWatch → すべてのアラーム | `raisetech-raisetimeline-`で始まる12個の状態。「OK」なら正常。作った直後は「データ不足」と出る | `aws_cloudwatch_metric_alarm` |
| アラームを開く →「履歴」 | いつ異常になり、いつ戻ったか | - |
| ロググループ →「メトリクスフィルター」 | 数えるログの条件が6個並ぶ | `aws_cloudwatch_log_metric_filter` |

通知は届かないので、自分で見に行きます。各アラームの意味は[監視運用設計書](../docs/design/monitoring-design.md#監視項目)にあります。

## RDS

RDSは、投稿やユーザーの情報を保存するPostgreSQLです。インターネットから届かないプライベートサブネットに置いています。

```hcl
# rds.tf
resource "aws_db_instance" "main" {
  engine_version          = "18.7"
  instance_class          = "db.t4g.micro"
  publicly_accessible     = false                # インターネットから接続させない
  storage_encrypted       = true
  backup_retention_period = 0                    # 自動バックアップなし
  password_wo             = ephemeral.aws_ssm_parameter.db_password.value
}
```

画面は「RDS → データベース → `raisetech-raisetimeline-db`」です。

| 見る画面 | 見る項目と値 | `rds.tf`のコード |
|---|---|---|
| 「接続とセキュリティ」 | パブリックアクセスが「いいえ」 | `publicly_accessible = false` |
| 「接続とセキュリティ」 | VPCセキュリティグループが`raisetech-raisetimeline-rds`だけ | `vpc_security_group_ids` |
| 「接続とセキュリティ」 | サブネットグループが`raisetech-raisetimeline-db`で、プライベートサブネット2つ | `aws_db_subnet_group.main` |
| 「設定」 | エンジンバージョンが18.7、クラスが`db.t4g.micro` | `engine_version`、`instance_class` |
| 「設定」 | ストレージが`gp3`の20GiBで、暗号化が有効 | `storage_type`、`allocated_storage`、`storage_encrypted` |
| 「設定」 | マルチAZが「いいえ」、削除保護が無効 | `multi_az = false`、`deletion_protection = false` |
| 「設定」 | パラメータグループが`default.postgres18` | 書いていない。AWSの既定の物が使われる |
| 「メンテナンスとバックアップ」 | 自動バックアップが無効、マイナーバージョンの自動アップグレードが無効 | `backup_retention_period = 0`、`auto_minor_version_upgrade = false` |

サブネットグループには2つのAZがありますが、DBが動くのは1つだけです。RDSが2つ以上のAZを求めるため、置ける場所の候補として2つを渡しています。

バックアップが無く、`skip_final_snapshot = true`で最後の控えも取らないため、`destroy`するとデータは戻せません。練習用の環境だからこその設定で、消えて困るデータがある環境では使いません。

## IAMロール

IAMロールは、AWSのサービスに持たせる「できることの一覧」です。APIのタスクには、使う場面の違う2つのロールがあります。

| ロール | 使う場面 | できること |
|---|---|---|
| `raisetech-raisetimeline-ecs-execution` | ECSがコンテナを起動するとき | イメージの取得、ログの書き込み、3つの秘密の値の受け渡し |
| `raisetech-raisetimeline-ecs-task` | 起動した後のAPIが動くとき | 画像用のS3の読み書きと削除 |

```hcl
# iam.tf：タスクロールの権限
statement {
  actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
  resources = ["${aws_s3_bucket.images.arn}/*"]   # 画像用のバケットの中だけ
}
```

| 見る画面 | 見る項目と値 | `iam.tf`のコード |
|---|---|---|
| IAM → ロール → `...-ecs-execution` →「許可」→ `start-api` | `ecr:`、`logs:`、`ssm:GetParameters`で始まる許可 | `aws_iam_policy_document.execution` |
| IAM → ロール → `...-ecs-task` →「許可」→ `images` | `s3:`の4つの許可と、画像用のバケットのARN | `aws_iam_policy_document.task` |
| 各ロール →「信頼関係」 | `ecs-tasks.amazonaws.com`だけが、このロールを使える | `aws_iam_policy_document.ecs_tasks_assume` |

「許可」の一覧でポリシーの名前の横を開くと、JSONが表示されます。コードの`actions`は`Action`、`resources`は`Resource`に当たります。`Resource`が`*`なのは`ecr:GetAuthorizationToken`だけです。この操作は対象を指定できないためで、ほかは対象を絞っています。

## 秘密の値

DBのパスワードなどは、SSMパラメータストアに暗号化して置きます。Terraformが乱数で作るため、コードには値がありません。

```hcl
# secrets.tf
resource "aws_ssm_parameter" "db_password" {
  name             = "/${local.name_prefix}/db-password"
  type             = "SecureString"                       # 暗号化して保存する
  value_wo         = ephemeral.aws_secretsmanager_random_password.db.random_password
  value_wo_version = local.db_password_version            # 値を変えるときに上げる番号
}
```

`ephemeral`は「その場かぎり」、`_wo`は書き込み専用（write-only）の意味です。この2つを使うと、値がTerraformの記録（state）に残りません。

| 見る画面 | 見る項目と値 | `secrets.tf`のコード |
|---|---|---|
| Systems Manager → パラメータストア | `/raisetech-raisetimeline/`で始まる3つがある | `aws_ssm_parameter`の3つ |
| 同じ一覧の「種類」 | 3つとも`SecureString` | `type = "SecureString"` |
| 各パラメータの説明 | `DB_PASSWORD`、`APP_JWT_SECRET`、`APP_INVITE_CODE` | `description`。APIに渡すときの環境変数の名前 |

`ephemeral "aws_secretsmanager_random_password"`は乱数を作る機能だけを借りる書き方です。Secrets Managerの画面を開いても、このアプリのシークレットはありません。

## コードに無いのにコンソールにある物

コンソールには、Terraformのコードを探しても見つからない物があります。AWSがほかの物に合わせて自動で作るためで、異常ではありません。

| 見つかる場所 | 物 | できた理由 |
|---|---|---|
| VPC → セキュリティグループ | `CloudFront-VPCOrigins-Service-SG` | VPCオリジンを作ると、CloudFrontが自分用に作る |
| EC2 → ネットワークインターフェイス | 説明が`CloudFront configured ENI`、`ELB app/...`、`RDSNetworkInterface`などの物 | VPCの中で使う接続口。VPCオリジン、ALB、RDS、Fargateのタスクがそれぞれ持つ |
| VPC → ルートテーブル | 名前の無い、メインが「はい」の物 | VPCと一緒にできる。このアプリのサブネットは専用のルートテーブルを使う |
| VPC → お使いのVPC | `172.31.0.0/16`のVPC | アカウントに最初からある既定のVPC。このアプリでは使わない |

ネットワークインターフェイスの一覧でパブリックIPv4アドレスが付いているのは、Fargateのタスクの物だけです。ALBとRDSに付いていないことから、外から直接つながらないことが分かります。

## destroyの前に見ておく順番

全部を細かく見る時間が無いときは、ブラウザからDBまで、通信が通る順に次の画面を開きます。

- [ ] CloudFrontの「ビヘイビア」で、`/api/*`とそれ以外の振り分けを見る
- [ ] CloudFrontの「VPCオリジン」で、つなぐ先が内部ALBだと確かめる
- [ ] VPCの「リソースマップ」で、サブネットとルートのつながりを見る
- [ ] セキュリティグループの`alb`、`api`、`rds`のインバウンドルールで、隣からだけ通すことを見る
- [ ] ALBの「リソースマップ」とターゲットグループで、タスクが`Healthy`だと確かめる
- [ ] ECSのタスク定義の「JSON」を、`ecs.tf`の`container_definitions`と見比べる
- [ ] RDSの「接続とセキュリティ」で、パブリックアクセスが「いいえ」だと確かめる
- [ ] IAMロール2つの「許可」のJSONを、`iam.tf`と見比べる
- [ ] CloudWatchのロググループで、APIのログを1つ開く
- [ ] CloudWatchの「すべてのアラーム」で、12個の状態と、どれか1つの履歴を見る

アプリの画面で投稿を1つ作ってから見ると、画像用のS3にファイルが増え、使われている様子も確かめられます。

Fargate、ALB、RDS、パブリックIPv4アドレスは、使っていなくても時間で料金がかかります。見終わったら、[使わない間のdestroy](../operations/aws-operations.md#使わない間のdestroy)に従って消します。

### destroyしても残る物

`infra/bootstrap`で作った物は、`infra/terraform`を`destroy`しても残ります。急いで見る必要はありません。

| 見る画面 | 見る項目と値 | `infra/bootstrap/main.tf`のコード |
|---|---|---|
| S3 → `raisetech-raisetimeline-tfstate-...` →「プロパティ」 | バージョニングが有効 | `aws_s3_bucket_versioning.tfstate` |
| 同じバケットの「管理」 | 古い版を90日で消すライフサイクルルール | `aws_s3_bucket_lifecycle_configuration.tfstate` |
| 請求とコスト管理 → 予算 → `raisetech-raisetimeline-monthly` | 月5ドルの予算 | `aws_budgets_budget.monthly` |

`tfstate`のバケットには、Terraformが「何を作ったか」を記録したファイル（state）が入っています。開いたりダウンロードしたりせず、設定だけを見ます。

`destroy`の後に同じ画面をもう一度開くと、一覧から消えていることも確かめられます。ECSのクラスターとタスク定義は、消した後もしばらく`INACTIVE`の表示で残ることがあります。

## 用語

| 用語 | 意味 |
|---|---|
| リージョン | AWSの設備がある地域。このアプリは東京（`ap-northeast-1`） |
| AZ | リージョンの中の、独立したデータセンターの区画 |
| CIDR | IPアドレスの範囲の書き方。`/16`は約6万5千個、`/24`は256個 |
| ARN | AWSの物を1つに特定する長い名前。アカウントIDを含むことが多い |
| ENI（ネットワークインターフェイス） | VPCの中で通信するための接続口。IPアドレスはここに付く |
| VPCオリジン | CloudFrontから、公開していないALBへつなぐための仕組み |
| OAC（オリジンアクセスコントロール） | CloudFrontがS3へ送る要求に署名を付け、S3が相手を確かめられるようにする仕組み |
| ゲートウェイエンドポイント | VPCからS3へ、インターネットを通らずにつなぐ無料の道 |
| state | Terraformが作った物の記録。コードと実物の差を調べるのに使う |
| `plan` / `apply` / `destroy` | 変更の予定を見る／実際に反映する／作った物を消す |
