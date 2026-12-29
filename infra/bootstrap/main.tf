# infra/terraform の state を置くS3バケットと、予算の通知。
# infra/terraform で管理すると、destroy で一緒に消えるため、別の構成として分ける。
# この構成自体のstateは手元（infra/bootstrap/terraform.tfstate、コミットしない）に置く。
# 失ったときは terraform import で取り込み直す。
# destroy はしない（infra/terraform を destroy した後も残す）。prevent_destroy で誤って消すのを防ぐ。

terraform {
  required_version = "~> 1.17.2"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }
}

locals {
  name_prefix = "raisetech-raisetimeline"
}

variable "aws_account_id" {
  description = "接続を許すAWSアカウントのID。terraform.tfvars に書き、リポジトリには含めない"
  type        = string

  validation {
    condition     = can(regex("^[0-9]{12}$", var.aws_account_id))
    error_message = "aws_account_id は12桁の数字で指定してください。"
  }
}

variable "budget_notification_email" {
  description = "予算の通知先のメールアドレス。terraform.tfvars に書き、リポジトリには含めない"
  type        = string
  # plan・apply の出力に出さない
  sensitive = true

  validation {
    condition     = can(regex("^[^@[:space:]]+@[^@[:space:]]+$", var.budget_notification_email))
    error_message = "budget_notification_email はメールアドレスの形で指定してください。"
  }
}

# 接続にはプロファイル raisetimeline だけを使う。想定と違うアカウントなら plan の時点で止まる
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

# ---------- stateのバケット ----------

resource "aws_s3_bucket" "tfstate" {
  # バケット名は全世界で一意のため、アカウントIDを付ける
  bucket = "${local.name_prefix}-tfstate-${var.aws_account_id}"

  lifecycle {
    prevent_destroy = true
  }

  tags = { Name = "${local.name_prefix}-tfstate" }
}

# apply のたびに前のstateを版として残し、誤った変更から戻せるようにする
resource "aws_s3_bucket_versioning" "tfstate" {
  bucket = aws_s3_bucket.tfstate.id

  versioning_configuration {
    status = "Enabled"
  }
}

# 古い版は90日で消す（容量はごく小さいが、無期限に溜めない）
resource "aws_s3_bucket_lifecycle_configuration" "tfstate" {
  bucket = aws_s3_bucket.tfstate.id

  rule {
    id     = "expire-old-versions"
    status = "Enabled"

    filter {}

    noncurrent_version_expiration {
      noncurrent_days = 90
    }

    # use_lockfile のロックは操作のたびに作って消すため、中身の無くなった削除の印も片付ける
    expiration {
      expired_object_delete_marker = true
    }
  }

  depends_on = [aws_s3_bucket_versioning.tfstate]
}

resource "aws_s3_bucket_server_side_encryption_configuration" "tfstate" {
  bucket = aws_s3_bucket.tfstate.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "tfstate" {
  bucket                  = aws_s3_bucket.tfstate.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "tfstate" {
  bucket = aws_s3_bucket.tfstate.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

# ---------- 予算の通知 ----------

# アカウント全体の費用が月5ドルを超えたらメールで知らせる。infra/terraform の destroy のし忘れに気付くために置く。
# 通知だけで、リソースは止まらない。
resource "aws_budgets_budget" "monthly" {
  name         = "${local.name_prefix}-monthly"
  budget_type  = "COST"
  limit_amount = "5"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  # クレジットや返金で相殺されると、使っていても通知が来ないため、差し引かずに数える
  cost_types {
    include_credit = false
    include_refund = false
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.budget_notification_email]
  }
}

output "tfstate_bucket" {
  description = "infra/terraform の backend.hcl の bucket に書く名前"
  value       = aws_s3_bucket.tfstate.bucket
}
