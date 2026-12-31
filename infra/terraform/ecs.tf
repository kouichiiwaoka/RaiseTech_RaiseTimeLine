# APIを動かすECS Fargate。パブリックサブネットに置き、外への通信だけにパブリックIPを使う。
# 受信は、セキュリティグループでALBからの8082番だけに絞る。

resource "aws_cloudwatch_log_group" "api" {
  name              = "/${local.name_prefix}/api"
  retention_in_days = 7
}

resource "aws_ecs_cluster" "main" {
  name = local.name_prefix
}

resource "aws_ecs_task_definition" "api" {
  family                   = "${local.name_prefix}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 2048
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }

  container_definitions = jsonencode([{
    name      = "api"
    image     = "${aws_ecr_repository.api.repository_url}:${var.api_image_tag}"
    essential = true

    portMappings = [{ containerPort = 8082, protocol = "tcp" }]

    # 渡す値の意味は docs/design/technical-architecture.md「本番で渡す環境変数」
    environment = [
      { name = "DB_HOST", value = aws_db_instance.main.address },
      { name = "DB_PORT", value = tostring(aws_db_instance.main.port) },
      { name = "DB_NAME", value = aws_db_instance.main.db_name },
      { name = "DB_USERNAME", value = aws_db_instance.main.username },
      { name = "APP_IMAGES_S3_BUCKET", value = aws_s3_bucket.images.bucket },
    ]

    # 値はタスク定義に書かず、起動のときにSSMから渡す
    secrets = [
      { name = "DB_PASSWORD", valueFrom = aws_ssm_parameter.db_password.arn },
      { name = "APP_JWT_SECRET", valueFrom = aws_ssm_parameter.jwt_secret.arn },
      { name = "APP_INVITE_CODE", valueFrom = aws_ssm_parameter.invite_code.arn },
    ]

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.api.name
        awslogs-region        = "ap-northeast-1"
        awslogs-stream-prefix = "api"
      }
    }
  }])

  lifecycle {
    # destroy はタグの指定なしで動く
    precondition {
      condition     = var.api_image_tag != ""
      error_message = "-var api_image_tag=<ECRにpushしたタグ> を指定してください。"
    }
  }
}

resource "aws_ecs_service" "api" {
  name            = "api"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count   = var.api_desired_count
  launch_type     = "FARGATE"

  # 0.5 vCPUでは起動に時間がかかるため、この間はヘルスチェックの失敗で作り直さない
  health_check_grace_period_seconds = 120

  network_configuration {
    subnets          = [for subnet in aws_subnet.public : subnet.id]
    security_groups  = [aws_security_group.api.id]
    assign_public_ip = true # ECRなどへ出るため。NATゲートウェイは作らない
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 8082
  }

  # 新しいタスクが起動できなければ、前の版に戻す
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  # 起動できないまま apply が成功しないようにする
  wait_for_steady_state = true

  # ALBにつながる前と、権限が付く前には作れない。destroy では逆の順に消える
  depends_on = [
    aws_lb_listener.http,
    aws_iam_role_policy.execution,
    aws_iam_role_policy.task,
    aws_vpc_security_group_egress_rule.api_https,
    aws_vpc_security_group_egress_rule.api_to_rds,
    aws_vpc_security_group_egress_rule.alb_to_api,
    aws_route_table_association.public,
  ]
}
