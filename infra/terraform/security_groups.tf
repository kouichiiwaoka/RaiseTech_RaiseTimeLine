# 通信の許可。CloudFront、ALB、Fargate、RDSの順に、隣からの通信だけを通す。
#
# - 名前と説明は、変えるとグループの作り直しになるため変えない。説明に日本語は使えない。
# - 規則は aws_vpc_security_group_*_rule で書き、グループの中に ingress / egress を書かない。
#   両方で書くと取り合いになり、互いに参照するグループでは循環もするため。
# - VPCのDNS、タスクの認証情報、時刻の同期への通信は、セキュリティグループの対象外のため規則は要らない。

# 既定のセキュリティグループは規則を空にして使えなくする
resource "aws_default_security_group" "default" {
  vpc_id = aws_vpc.main.id
  tags   = { Name = "${local.name_prefix}-default-unused" }
}

# ---------- 内部ALB ----------

resource "aws_security_group" "alb" {
  name        = "${local.name_prefix}-alb"
  description = "Internal ALB: HTTP from CloudFront only"
  vpc_id      = aws_vpc.main.id
  tags        = { Name = "${local.name_prefix}-alb" }
}

# CloudFrontからオリジンへの通信元のIP範囲（AWS管理）
data "aws_ec2_managed_prefix_list" "cloudfront" {
  name = "com.amazonaws.global.cloudfront.origin-facing"
}

# このプレフィックスリストは規則の数を約55件分使う（上限は既定で60）。ALBの受信に、ほかの規則はほぼ足せない
resource "aws_vpc_security_group_ingress_rule" "alb_from_cloudfront" {
  security_group_id = aws_security_group.alb.id
  description       = "HTTP from CloudFront"
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
  prefix_list_id    = data.aws_ec2_managed_prefix_list.cloudfront.id
}

resource "aws_vpc_security_group_egress_rule" "alb_to_api" {
  security_group_id            = aws_security_group.alb.id
  description                  = "API on Fargate"
  ip_protocol                  = "tcp"
  from_port                    = 8082
  to_port                      = 8082
  referenced_security_group_id = aws_security_group.api.id
}

# ---------- Fargate（API） ----------

resource "aws_security_group" "api" {
  name        = "${local.name_prefix}-api"
  description = "API on Fargate: from ALB only"
  vpc_id      = aws_vpc.main.id
  tags        = { Name = "${local.name_prefix}-api" }
}

resource "aws_vpc_security_group_ingress_rule" "api_from_alb" {
  security_group_id            = aws_security_group.api.id
  description                  = "API from ALB"
  ip_protocol                  = "tcp"
  from_port                    = 8082
  to_port                      = 8082
  referenced_security_group_id = aws_security_group.alb.id
}

# ECR、SSM、CloudWatch Logs、S3へつなぐ。S3のほかはゲートウェイエンドポイントを通らず、宛先のIPも決まらないため、宛先は絞れない
resource "aws_vpc_security_group_egress_rule" "api_https" {
  security_group_id = aws_security_group.api.id
  description       = "HTTPS to AWS services"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_vpc_security_group_egress_rule" "api_to_rds" {
  security_group_id            = aws_security_group.api.id
  description                  = "PostgreSQL on RDS"
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
  referenced_security_group_id = aws_security_group.rds.id
}

# ---------- RDS ----------

# 自分から外へつなぐことは無いため、送信の規則は作らない
resource "aws_security_group" "rds" {
  name        = "${local.name_prefix}-rds"
  description = "RDS: PostgreSQL from API only"
  vpc_id      = aws_vpc.main.id
  tags        = { Name = "${local.name_prefix}-rds" }
}

resource "aws_vpc_security_group_ingress_rule" "rds_from_api" {
  security_group_id            = aws_security_group.rds.id
  description                  = "PostgreSQL from API"
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
  referenced_security_group_id = aws_security_group.api.id
}
