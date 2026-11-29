# What you read after `tofu apply` (A52; plan 3.4 items 4 and 6). None of it is a secret.

output "server_address" {
  description = "The fixed public address (Elastic IP). The app's DNS record points here."
  value       = aws_eip.app.public_ip
}

output "app_host" {
  description = "The name the app is served at."
  value       = local.app_host
}

output "server_id" {
  description = "The server's instance ID."
  value       = aws_instance.app.id
}

output "photo_bucket" {
  description = "Private bucket for photo originals (passed to the app as PHOTO_BUCKET, A52b)."
  value       = aws_s3_bucket.this["photos"].bucket
}

output "backup_bucket" {
  description = "Private bucket for the nightly encrypted backups."
  value       = aws_s3_bucket.this["backups"].bucket
}

output "deploy_bucket" {
  description = "Private bucket for the deploy package."
  value       = aws_s3_bucket.this["deploy"].bucket
}

# The four plain values to type into the repository's settings (Settings, Secrets and variables, Actions).
# None of them is a password.
output "github_values" {
  description = "The four GitHub settings: AWS_ROLE_ARN, AWS_REGION, EC2_INSTANCE_ID, DEPLOY_BUCKET."
  value = {
    AWS_ROLE_ARN    = aws_iam_role.deploy.arn
    AWS_REGION      = var.region
    EC2_INSTANCE_ID = aws_instance.app.id
    DEPLOY_BUCKET   = aws_s3_bucket.this["deploy"].bucket
  }
}
