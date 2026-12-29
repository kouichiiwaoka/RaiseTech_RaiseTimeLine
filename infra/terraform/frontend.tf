# ビルドした画面（frontend/dist）を置くバケット。読めるのは、このアプリのCloudFront（cloudfront.tf）だけ。
# ファイルは中身が入れ替わるたびに置き直すため、Terraformでは管理しない（operations/aws-operations.md「画面の配置」）。

resource "aws_s3_bucket" "frontend" {
  # バケット名は全世界で一意のため、アカウントIDを付ける
  bucket = "${local.name_prefix}-frontend-${var.aws_account_id}"
  # 画面のファイルが残っていても destroy で消す。同じ理由で、版も残さない
  force_destroy = true
  tags          = { Name = "${local.name_prefix}-frontend" }
}

resource "aws_s3_bucket_public_access_block" "frontend" {
  bucket                  = aws_s3_bucket.frontend.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "frontend" {
  bucket = aws_s3_bucket.frontend.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "frontend" {
  bucket = aws_s3_bucket.frontend.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

# CloudFrontがS3へ送るリクエストに署名を付ける
resource "aws_cloudfront_origin_access_control" "frontend" {
  name                              = "${local.name_prefix}-frontend"
  description                       = "Frontend bucket"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

data "aws_iam_policy_document" "frontend_bucket" {
  statement {
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.frontend.arn}/*"]

    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }

    # ほかのディストリビューションからは読めないようにする
    condition {
      test     = "StringEquals"
      variable = "aws:SourceArn"
      values   = [aws_cloudfront_distribution.main.arn]
    }
  }
}

resource "aws_s3_bucket_policy" "frontend" {
  bucket = aws_s3_bucket.frontend.id
  policy = data.aws_iam_policy_document.frontend_bucket.json

  # バケットの設定を同時に変えると、競合して失敗することがある
  depends_on = [aws_s3_bucket_public_access_block.frontend]
}
