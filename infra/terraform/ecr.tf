# APIのコンテナのイメージを置く。

resource "aws_ecr_repository" "api" {
  name = "${local.name_prefix}-api"
  # 同じタグの上書きを断り、動いているイメージがどのビルドかを後から確かめられるようにする
  image_tag_mutability = "IMMUTABLE"
  # イメージが残っていても destroy で消す
  force_delete = true

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = { Name = "${local.name_prefix}-api" }
}

resource "aws_ecr_lifecycle_policy" "api" {
  repository = aws_ecr_repository.api.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the latest 5 images"
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 5
      }
      action = { type = "expire" }
    }]
  })
}
