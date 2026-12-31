# 本番のネットワーク（docs/design/technical-architecture.md「本番の構成」）。
# NATゲートウェイは費用がかかるため作らない。Fargateはパブリックサブネットからインターネットゲートウェイを通って外へ出る。

locals {
  vpc_cidr = "10.30.0.0/16"

  # AZの名前（ap-northeast-1a など）とIDの対応はアカウントごとに違うため、IDで指定する。
  # apne1-az3 はCloudFrontのVPCオリジンに対応していないため使わない。
  # 内部ALBは有効なAZのタスクにしか振り分けないため、パブリックとプライベートで同じ2つのAZを使う
  subnets = {
    az1 = { az_id = "apne1-az1", public_cidr = "10.30.1.0/24", private_cidr = "10.30.11.0/24" }
    az4 = { az_id = "apne1-az4", public_cidr = "10.30.2.0/24", private_cidr = "10.30.12.0/24" }
  }
}

resource "aws_vpc" "main" {
  cidr_block = local.vpc_cidr

  # RDSのエンドポイントなどの名前の解決に使う
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = { Name = "${local.name_prefix}-vpc" }
}

# Fargateが外へ出る経路。CloudFrontのVPCオリジンの条件でもある
resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id
  tags   = { Name = "${local.name_prefix}-igw" }
}

# ---------- サブネットとルート ----------

# Fargateを置く
resource "aws_subnet" "public" {
  for_each = local.subnets

  vpc_id               = aws_vpc.main.id
  availability_zone_id = each.value.az_id
  cidr_block           = each.value.public_cidr

  # パブリックIPv4は有料のため自動では付けない。Fargateのサービスの側で付ける
  map_public_ip_on_launch = false

  tags = { Name = "${local.name_prefix}-public-${each.key}" }
}

# 内部ALBとRDSを置く
resource "aws_subnet" "private" {
  for_each = local.subnets

  vpc_id               = aws_vpc.main.id
  availability_zone_id = each.value.az_id
  cidr_block           = each.value.private_cidr

  tags = { Name = "${local.name_prefix}-private-${each.key}" }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }

  tags = { Name = "${local.name_prefix}-public-rt" }
}

resource "aws_route_table_association" "public" {
  for_each = aws_subnet.public

  subnet_id      = each.value.id
  route_table_id = aws_route_table.public.id
}

# VPCの中のルートだけを持つ。メインルートテーブルの設定に左右されないよう専用に作る
resource "aws_route_table" "private" {
  vpc_id = aws_vpc.main.id
  tags   = { Name = "${local.name_prefix}-private-rt" }
}

resource "aws_route_table_association" "private" {
  for_each = aws_subnet.private

  subnet_id      = each.value.id
  route_table_id = aws_route_table.private.id
}

# FargateからS3へ、インターネットを通らずに無料でつなぐ。
# ECRのイメージの層もS3から取るため、ポリシーで画像用のバケットだけに絞ると起動できなくなる。
# 画像用のバケットを使える相手は、タスクロールとバケットの側で絞る
resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.main.id
  service_name      = "com.amazonaws.ap-northeast-1.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [aws_route_table.public.id]

  tags = { Name = "${local.name_prefix}-s3" }
}
