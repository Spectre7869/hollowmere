output "bucket_name" {
  description = "Upload client/dist/web here (see deploy/README.md for the Cache-Control per prefix)."
  value       = aws_s3_bucket.site.id
}

output "distribution_id" {
  description = "Invalidate /index.html here after each upload."
  value       = aws_cloudfront_distribution.site.id
}

output "site_url" {
  description = "Public https URL of the client."
  value       = "https://${length(var.aliases) > 0 ? var.aliases[0] : aws_cloudfront_distribution.site.domain_name}"
}
