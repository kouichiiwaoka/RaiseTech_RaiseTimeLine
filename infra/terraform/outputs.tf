# 配置と確認で使う値。秘密の値は出さない。URLとバケット名にはアカウントIDが入るため、Issue・PRに貼らない。

output "ecr_repository_url" {
  description = "APIのイメージをpushする先"
  value       = aws_ecr_repository.api.repository_url
}

output "images_bucket" {
  description = "APP_IMAGES_S3_BUCKET に渡す名前"
  value       = aws_s3_bucket.images.bucket
}

output "db_host" {
  description = "DB_HOST に渡す名前"
  value       = aws_db_instance.main.address
}

output "db_name" {
  description = "DB_NAME に渡す名前"
  value       = aws_db_instance.main.db_name
}
