# APIへ渡す秘密の値。乱数で作り、SSM Parameter Store（SecureString）に置く。
#
# ephemeral と *_wo（write-only）は、値をstateにも計画ファイルにも残さない。
# 値を変えるときは、下の版の数字を上げて apply する（operations/aws-operations.md「秘密の値」）。

locals {
  # DBのパスワードの版。SSMとRDSで同じ値にするため、必ず両方がこの1つを見る
  db_password_version = 1
  # トークンの署名の鍵の版。上げると、発行済みのアクセストークンは使えなくなる
  jwt_secret_version = 1
  # 招待コードの版。上げてタスクを作り直した後は、前のコードでは登録できなくなる
  invite_code_version = 1
}

# 乱数を作るだけで、Secrets Managerには何も保存しない（費用もかからない）。
# 英数字だけにするのは、Springが ${...} を別の値に置き換えるためと、RDSで使えない記号を避けるため
ephemeral "aws_secretsmanager_random_password" "db" {
  password_length     = 32
  exclude_punctuation = true
}

# 英数字64文字は、そのままbase64として読むと48バイトの鍵になる（APP_JWT_SECRET は32バイト以上が要る）
ephemeral "aws_secretsmanager_random_password" "jwt" {
  password_length     = 64
  exclude_punctuation = true
}

# 登録に要る、利用者に共通の招待コード。人が入力するため、APIが受け付ける最短の16文字にし、見分けにくい文字を除く
ephemeral "aws_secretsmanager_random_password" "invite_code" {
  password_length     = 16
  exclude_punctuation = true
  exclude_characters  = "0O1lI"
}

resource "aws_ssm_parameter" "db_password" {
  name             = "/${local.name_prefix}/db-password"
  description      = "DB_PASSWORD"
  type             = "SecureString"
  value_wo         = ephemeral.aws_secretsmanager_random_password.db.random_password
  value_wo_version = local.db_password_version
}

resource "aws_ssm_parameter" "jwt_secret" {
  name             = "/${local.name_prefix}/jwt-secret"
  description      = "APP_JWT_SECRET"
  type             = "SecureString"
  value_wo         = ephemeral.aws_secretsmanager_random_password.jwt.random_password
  value_wo_version = local.jwt_secret_version
}

resource "aws_ssm_parameter" "invite_code" {
  name             = "/${local.name_prefix}/invite-code"
  description      = "APP_INVITE_CODE"
  type             = "SecureString"
  value_wo         = ephemeral.aws_secretsmanager_random_password.invite_code.random_password
  value_wo_version = local.invite_code_version
}

# RDSには、乱数を直接ではなく、SSMに書いた値を読み直して渡す。
# 乱数は実行のたびに変わるため、途中で失敗して apply をやり直すと、SSMとRDSの値がずれる
ephemeral "aws_ssm_parameter" "db_password" {
  arn             = aws_ssm_parameter.db_password.arn
  with_decryption = true
}
