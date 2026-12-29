# 投稿の画像を置くバケット。ブラウザやCloudFrontからは直接つながず、APIを通して読み書きする。
# 使えるようにするAPIのタスクロールは、Fargateと一緒に作る（#115）。

resource "aws_s3_bucket" "images" {
  # バケット名は全世界で一意のため、アカウントIDを付ける
  bucket = "${local.name_prefix}-images-${var.aws_account_id}"
  # 画像が残っていても destroy で消す。同じ理由で、版も残さない
  force_destroy = true
  tags          = { Name = "${local.name_prefix}-images" }
}

resource "aws_s3_bucket_public_access_block" "images" {
  bucket                  = aws_s3_bucket.images.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "images" {
  bucket = aws_s3_bucket.images.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "images" {
  bucket = aws_s3_bucket.images.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}
