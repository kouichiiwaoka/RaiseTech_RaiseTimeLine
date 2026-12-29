# 配置と確認で使う値。秘密の値は出さない。URLとバケット名にはアカウントIDが入るため、Issue・PRに貼らない。

output "ecr_repository_url" {
  description = "APIのイメージをpushする先"
  value       = aws_ecr_repository.api.repository_url
}

output "images_bucket" {
  description = "APP_IMAGES_S3_BUCKET に渡す名前"
  value       = aws_s3_bucket.images.bucket
}

output "api_image_tag" {
  description = "最後に apply で指定したAPIのイメージのタグ。起動に失敗して前の版に戻ったときは、動いているものと違う"
  value       = var.api_image_tag
}

output "api_log_group" {
  description = "APIのログのロググループ"
  value       = aws_cloudwatch_log_group.api.name
}

output "app_url" {
  description = "利用者に配るURL。destroy して作り直すと変わる"
  value       = "https://${aws_cloudfront_distribution.main.domain_name}"
}

output "frontend_bucket" {
  description = "ビルドした画面を置くバケット"
  value       = aws_s3_bucket.frontend.bucket
}

output "db_host" {
  description = "DB_HOST に渡す名前"
  value       = aws_db_instance.main.address
}

output "db_name" {
  description = "DB_NAME に渡す名前"
  value       = aws_db_instance.main.db_name
}
