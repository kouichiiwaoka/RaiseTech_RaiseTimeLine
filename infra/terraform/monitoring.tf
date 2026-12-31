# 本番の異常を見張るCloudWatchのアラーム。項目と条件の正本は docs/design/monitoring-design.md「監視項目」。
# 通知は送らない。状態と履歴をCloudWatchの画面で見る（docs/deployment.md「本番の異常を確かめる」）。

locals {
  log_metric_namespace = "${local.name_prefix}/api"

  # APIのログから数えるもの。5分の件数が threshold 以上なら異常とする。
  # path は、型が決まらないリクエストには付かない。付いていない行も数えるため、NOT EXISTS を書く
  log_alarms = {
    server-errors = {
      description = "MO-2: 500番台の応答"
      threshold   = 1
      # /api/health は MO-1 で見る
      pattern = "{ ($.event = \"request_completed\") && ($.status >= 500) && (($.path NOT EXISTS) || ($.path != \"/api/health\")) }"
    }
    error-logs = {
      description = "MO-3: ERRORのログ"
      threshold   = 1
      # HealthController（MO-1で見る）と ImageController（MO-7で見る）の文言を除く。文言を変えたら、ここも変える
      pattern = "{ ($.level = \"ERROR\") && ($.message != \"DBに問い合わせできません\") && ($.message != \"画像のファイルがありません*\") }"
    }
    slow-requests = {
      description = "MO-4: 3秒以上かかったリクエスト"
      threshold   = 5
      # 画像の投稿は処理に、画像の取得は利用者の回線に時間がかかるため除く
      pattern = "{ ($.event = \"request_completed\") && ($.duration_ms >= 3000) && (($.path NOT EXISTS) || (($.path != \"/api/health\") && ($.path != \"/api/images/{id}\") && (($.path != \"/api/posts\") || ($.method != \"POST\")))) }"
    }
    login-failures = {
      description = "MO-5: ログインの失敗と、断ったログイン"
      threshold   = 20
      pattern     = "{ ($.event = \"login_failed\") || ($.event = \"login_blocked\") }"
    }
    refresh-token-reused = {
      description = "MO-6: 使用済みリフレッシュトークンの再使用"
      threshold   = 1
      pattern     = "{ $.event = \"refresh_token_reused\" }"
    }
    missing-images = {
      description = "MO-7: 画像のファイルの欠落"
      threshold   = 1
      # ImageController の文言。変えたら、ここも変える
      pattern = "{ ($.level = \"ERROR\") && ($.message = \"画像のファイルがありません*\") }"
    }
  }
}

# ---------- APIとDBが動いているか（MO-1） ----------

# /api/health はDBも確かめるため、DBにつながらないときも0個になる
resource "aws_cloudwatch_metric_alarm" "api_health" {
  alarm_name          = "${local.name_prefix}-api-health"
  alarm_description   = "MO-1: ヘルスチェックに通っているAPIのタスクが無い"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HealthyHostCount"
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 2
  comparison_operator = "LessThanThreshold"
  threshold           = 1
  # タスクが1つも無いと、値が届かないことがある
  treat_missing_data = "breaching"

  dimensions = {
    LoadBalancer = aws_lb.api.arn_suffix
    TargetGroup  = aws_lb_target_group.api.arn_suffix
  }
}

# ---------- ログから数えるもの（MO-2からMO-7） ----------

resource "aws_cloudwatch_log_metric_filter" "api" {
  for_each = local.log_alarms

  name           = "${local.name_prefix}-${each.key}"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = each.value.pattern

  metric_transformation {
    namespace = local.log_metric_namespace
    name      = each.key
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "api_logs" {
  for_each = local.log_alarms

  alarm_name          = "${local.name_prefix}-${each.key}"
  alarm_description   = each.value.description
  namespace           = local.log_metric_namespace
  metric_name         = aws_cloudwatch_log_metric_filter.api[each.key].metric_transformation[0].name
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = each.value.threshold
  # 当たるログが無い間は、値が届かない
  treat_missing_data = "notBreaching"
}

# APIが応答を返せなかったときは、APIのログに残らない
resource "aws_cloudwatch_metric_alarm" "alb_errors" {
  alarm_name          = "${local.name_prefix}-alb-errors"
  alarm_description   = "MO-2: APIの代わりにALBが返した500番台の応答"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HTTPCode_ELB_5XX_Count"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 1
  treat_missing_data  = "notBreaching"

  dimensions = {
    LoadBalancer = aws_lb.api.arn_suffix
  }
}

# ---------- APIの負荷（MO-8） ----------

# 画像の投稿の間は高くなるため、15分続いたときだけ異常とする
resource "aws_cloudwatch_metric_alarm" "api_cpu" {
  alarm_name          = "${local.name_prefix}-api-cpu"
  alarm_description   = "MO-8: APIのCPUの使用率が高い"
  namespace           = "AWS/ECS"
  metric_name         = "CPUUtilization"
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 3
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 80
  treat_missing_data  = "notBreaching"

  dimensions = {
    ClusterName = aws_ecs_cluster.main.name
    ServiceName = aws_ecs_service.api.name
  }
}

resource "aws_cloudwatch_metric_alarm" "api_memory" {
  alarm_name          = "${local.name_prefix}-api-memory"
  alarm_description   = "MO-8: APIのメモリの使用率が高い"
  namespace           = "AWS/ECS"
  metric_name         = "MemoryUtilization"
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 90
  treat_missing_data  = "notBreaching"

  dimensions = {
    ClusterName = aws_ecs_cluster.main.name
    ServiceName = aws_ecs_service.api.name
  }
}

# ---------- DBの容量と負荷（MO-9） ----------

resource "aws_cloudwatch_metric_alarm" "db_storage" {
  alarm_name          = "${local.name_prefix}-db-storage"
  alarm_description   = "MO-9: DBの空き容量が少ない"
  namespace           = "AWS/RDS"
  metric_name         = "FreeStorageSpace"
  statistic           = "Minimum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "LessThanThreshold"
  threshold           = 2 * 1024 * 1024 * 1024 # 2GB。全体の20GBの1割
  treat_missing_data  = "notBreaching"

  dimensions = {
    DBInstanceIdentifier = aws_db_instance.main.identifier
  }
}

resource "aws_cloudwatch_metric_alarm" "db_cpu" {
  alarm_name          = "${local.name_prefix}-db-cpu"
  alarm_description   = "MO-9: DBのCPUの使用率が高い"
  namespace           = "AWS/RDS"
  metric_name         = "CPUUtilization"
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 3
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 80
  treat_missing_data  = "notBreaching"

  dimensions = {
    DBInstanceIdentifier = aws_db_instance.main.identifier
  }
}
