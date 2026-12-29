# CloudFront（VPCオリジン）から受けて、Fargateへ渡す内部ALB。インターネットからは接続できない。

resource "aws_lb" "api" {
  name               = "${local.name_prefix}-alb"
  internal           = true
  load_balancer_type = "application"
  security_groups    = [aws_security_group.alb.id]
  subnets            = [for subnet in aws_subnet.private : subnet.id]

  # 形の崩れたヘッダーは、APIへ渡さずに捨てる
  drop_invalid_header_fields = true
  # destroy で消せるようにする
  enable_deletion_protection = false

  tags = { Name = "${local.name_prefix}-alb" }
}

resource "aws_lb_target_group" "api" {
  name        = "${local.name_prefix}-api"
  port        = 8082
  protocol    = "HTTP"
  vpc_id      = aws_vpc.main.id
  target_type = "ip" # Fargateのタスクは、IPアドレスで登録する

  # タスクの入れ替えとdestroyを長く待たせない
  deregistration_delay = 30

  # DBにつながらないと503になり、ECSがタスクを作り直す
  health_check {
    path                = "/api/health"
    matcher             = "200"
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }

  tags = { Name = "${local.name_prefix}-api" }
}

# CloudFrontとALBの間はVPCの中だけを通るため、HTTPで受ける
resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.api.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
}
