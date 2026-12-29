# 接続にはプロファイル raisetimeline だけを使う（operations/aws-operations.md）。
# 想定と違うアカウントなら、allowed_account_ids により plan の時点で止まる。
provider "aws" {
  region              = "ap-northeast-1"
  profile             = "raisetimeline"
  allowed_account_ids = [var.aws_account_id]

  default_tags {
    tags = {
      Project    = local.name_prefix
      ManagedBy  = "terraform"
      Repository = "RaiseTech_RaiseTimeLine"
    }
  }
}
