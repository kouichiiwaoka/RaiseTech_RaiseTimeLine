# 投稿などのデータを置くPostgreSQL。使わない間は、データも含めて destroy で消す。

resource "aws_db_subnet_group" "main" {
  name        = "${local.name_prefix}-db"
  description = "Private subnets for RDS"
  subnet_ids  = [for subnet in aws_subnet.private : subnet.id]
  tags        = { Name = "${local.name_prefix}-db" }
}

resource "aws_db_instance" "main" {
  identifier = "${local.name_prefix}-db"

  engine         = "postgres"
  engine_version = "18.7"
  instance_class = "db.t4g.micro"
  # 版を固定する。自動で上がると、コードとの差分が出る
  auto_minor_version_upgrade = false

  allocated_storage = 20
  storage_type      = "gp3"
  storage_encrypted = true

  db_name  = "raisetimeline"
  username = "raisetimeline"
  # stateに残さない。値の作り方と変え方は secrets.tf
  password_wo         = ephemeral.aws_ssm_parameter.db_password.value
  password_wo_version = local.db_password_version

  # TLSを使わない接続は、PostgreSQL 15以降の既定（rds.force_ssl = 1）が断る
  multi_az               = false
  publicly_accessible    = false
  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.rds.id]

  # destroy ですべて消えるように、削除の保護・スナップショット・自動バックアップを残さない
  deletion_protection      = false
  skip_final_snapshot      = true
  backup_retention_period  = 0
  delete_automated_backups = true

  # 変更を次のメンテナンスの時間まで待たせない
  apply_immediately = true

  tags = { Name = "${local.name_prefix}-db" }
}
