variable "api_image_tag" {
  description = "動かすAPIのイメージのタグ（ECRにpushしたもの）。plan と apply で -var を使って渡す"
  type        = string
  default     = ""
}

variable "api_desired_count" {
  description = "動かすAPIのタスクの数。イメージがまだ無い最初の apply だけ 0 を渡す（docs/deployment.md「本番を作る」）"
  type        = number
  default     = 1

  validation {
    condition     = contains([0, 1], var.api_desired_count)
    error_message = "api_desired_count は 0 か 1 で指定してください。"
  }
}

variable "aws_account_id" {
  description = "接続を許すAWSアカウントのID。terraform.tfvars に書き、リポジトリには含めない"
  type        = string

  validation {
    condition     = can(regex("^[0-9]{12}$", var.aws_account_id))
    error_message = "aws_account_id は12桁の数字で指定してください。"
  }
}
