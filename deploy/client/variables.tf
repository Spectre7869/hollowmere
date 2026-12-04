variable "region" {
  description = "AWS region for the S3 bucket. CloudFront itself is global."
  type        = string
  default     = "us-east-1"
}

variable "bucket_name" {
  description = "Globally unique name of the private S3 bucket that holds client/dist/web."
  type        = string
}

variable "world_server_domain" {
  description = <<-EOT
    Same-origin mode (recommended): the World_Server's https host name, without scheme or path
    (for example "world.example.com"). CloudFront routes /api/* and /colyseus/* to it.
    Leave empty for cross-origin mode, where the client was built with VITE_WORLD_SERVER_URL.
  EOT
  type        = string
  default     = ""

  validation {
    condition     = can(regex("^([a-z0-9-]+\\.)*[a-z0-9-]+$", var.world_server_domain)) || var.world_server_domain == ""
    error_message = "world_server_domain must be a bare host name such as world.example.com."
  }
}

variable "aliases" {
  description = "Custom domain names for the site (for example [\"hollowmere.example.com\"]). Empty uses the *.cloudfront.net name."
  type        = list(string)
  default     = []
}

variable "acm_certificate_arn" {
  description = "ACM certificate in us-east-1 covering the aliases. Empty uses the default *.cloudfront.net certificate."
  type        = string
  default     = ""
}

variable "price_class" {
  description = "CloudFront price class."
  type        = string
  default     = "PriceClass_100"
}

variable "csp_file" {
  description = "Path to the header-form CSP written by the client production build. Empty uses client/dist/deploy/content-security-policy.txt in this repository."
  type        = string
  default     = ""
}
