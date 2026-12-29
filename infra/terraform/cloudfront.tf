# インターネットからのただ1つの入口。/api/* は内部ALBへ、ほかは画面用のS3へ渡す。
# 画面とAPIが同じオリジンになるため、CORSの設定は要らない。

locals {
  frontend_origin_id = "frontend"
  api_origin_id      = "api"
}

# ---------- AWSが管理するポリシー ----------

data "aws_cloudfront_cache_policy" "optimized" {
  name = "Managed-CachingOptimized"
}

data "aws_cloudfront_cache_policy" "disabled" {
  name = "Managed-CachingDisabled"
}

# Authorizationを含むすべてのヘッダーと、Cookie、クエリをオリジンへ渡す
data "aws_cloudfront_origin_request_policy" "all_viewer" {
  name = "Managed-AllViewer"
}

# ---------- 画面の応答 ----------

resource "aws_cloudfront_function" "rewrite_spa_url" {
  name    = "${local.name_prefix}-rewrite-spa-url"
  comment = "Return index.html for page URLs"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = file("${path.module}/functions/rewrite-spa-url.js")
}

# APIの応答のヘッダーはSpring Securityが付けるため、画面の応答だけに付ける
resource "aws_cloudfront_response_headers_policy" "frontend" {
  name    = "${local.name_prefix}-frontend"
  comment = "Security headers for the frontend"

  security_headers_config {
    content_security_policy {
      override = true
      # 画像はJavaScriptで取り、Blobから作ったURLで表示するため、img-srcにblob:が要る
      content_security_policy = join("; ", [
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self' blob:",
        "connect-src 'self'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ])
    }

    strict_transport_security {
      override                   = true
      access_control_max_age_sec = 31536000
    }

    content_type_options {
      override = true
    }

    frame_options {
      override     = true
      frame_option = "DENY"
    }

    referrer_policy {
      override        = true
      referrer_policy = "no-referrer"
    }
  }
}

# ---------- 内部ALBへの入口 ----------

# CloudFrontとALBの間は、インターネットを通らない。ALBに証明書が無いため、HTTPでつなぐ
resource "aws_cloudfront_vpc_origin" "api" {
  vpc_origin_endpoint_config {
    name                   = "${local.name_prefix}-api"
    arn                    = aws_lb.api.arn
    http_port              = 80
    https_port             = 443
    origin_protocol_policy = "http-only"

    # HTTPでつなぐため使わないが、指定が必須
    origin_ssl_protocols {
      items    = ["TLSv1.2"]
      quantity = 1
    }
  }

  tags = { Name = "${local.name_prefix}-api" }

  # VPCにインターネットゲートウェイが付いていることが、作る条件になっている
  depends_on = [aws_internet_gateway.main]
}

# ---------- ディストリビューション ----------

resource "aws_cloudfront_distribution" "main" {
  comment             = local.name_prefix
  enabled             = true
  is_ipv6_enabled     = true
  http_version        = "http2and3"
  default_root_object = "index.html"
  # 日本を含み、すべての地域を使うより安い
  price_class = "PriceClass_200"

  origin {
    origin_id                = local.frontend_origin_id
    domain_name              = aws_s3_bucket.frontend.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.frontend.id
  }

  origin {
    origin_id   = local.api_origin_id
    domain_name = aws_lb.api.dns_name

    vpc_origin_config {
      vpc_origin_id = aws_cloudfront_vpc_origin.api.id
      # 大きい画像4枚の投稿に時間がかかるため、標準の30秒から延ばす。
      # ALBが60秒で切るため、ここだけ長くしても効かない
      origin_read_timeout = 60
    }
  }

  # 画面
  default_cache_behavior {
    target_origin_id           = local.frontend_origin_id
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = data.aws_cloudfront_cache_policy.optimized.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.frontend.id

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.rewrite_spa_url.arn
    }
  }

  # API。人によって応答が違うため、キャッシュしない
  ordered_cache_behavior {
    path_pattern             = "/api/*"
    target_origin_id         = local.api_origin_id
    viewer_protocol_policy   = "https-only"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    cache_policy_id          = data.aws_cloudfront_cache_policy.disabled.id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_viewer.id
  }

  # custom_error_response は書かない。APIの403と404までHTMLに変わるため

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  # 独自ドメインを使わないため、cloudfront.net の証明書を使う
  viewer_certificate {
    cloudfront_default_certificate = true
  }

  tags = { Name = local.name_prefix }

  # APIが安定して動いてから公開する。イメージの版は確かめないため、古いタグを渡さない
  # （operations/aws-operations.md「APIのイメージの配置」）
  depends_on = [aws_ecs_service.api]
}
