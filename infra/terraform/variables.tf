variable "api_image_tag" {
  description = "動かすAPIのイメージのタグ（ECRにpushしたもの）。plan と apply で -var を使って渡す"
  type        = string
  default     = ""
}

variable "aws_account_id" {
  description = "接続を許すAWSアカウントのID。terraform.tfvars に書き、リポジトリには含めない"
  type        = string

  validation {
    condition     = can(regex("^[0-9]{12}$", var.aws_account_id))
    error_message = "aws_account_id は12桁の数字で指定してください。"
  }
}
