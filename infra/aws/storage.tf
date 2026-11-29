# Three private buckets: photos, backups and the deploy package (A52; plan 3.1, 3.3).
#
# Names must be unique across all of AWS, so each is the stack name, its purpose and your account number.
# Every bucket: all four public-access blocks on, encryption on, a rule that refuses any request not sent over
# HTTPS, and a rule that clears unfinished uploads after 7 days (they would otherwise be billed until cleared).

data "aws_caller_identity" "current" {}

locals {
  buckets = {
    photos  = "${local.name}-photos-${data.aws_caller_identity.current.account_id}"
    backups = "${local.name}-backups-${data.aws_caller_identity.current.account_id}"
    deploy  = "${local.name}-deploy-${data.aws_caller_identity.current.account_id}"
  }
}

resource "aws_s3_bucket" "this" {
  for_each = local.buckets

  bucket = each.value

  # Rehearsal: one destroy empties and removes the bucket. Go-live: a bucket that still holds photos or backups
  # refuses to be deleted, so a wrong command cannot lose data (tear-down list in the README).
  force_destroy = var.rehearsal

  tags = {
    Name    = each.value
    Purpose = each.key
  }
}

resource "aws_s3_bucket_public_access_block" "this" {
  for_each = aws_s3_bucket.this

  bucket                  = each.value.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "this" {
  for_each = aws_s3_bucket.this

  bucket = each.value.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256" # S3's own keys: no key service, no charge
    }
  }
}

# Photos and backups keep the old copy of an overwritten file, so nothing can silently replace an original or a backup.
# The deploy bucket is versioned too, for its retention rule below.
resource "aws_s3_bucket_versioning" "this" {
  for_each = aws_s3_bucket.this

  bucket = each.value.id

  versioning_configuration {
    status = "Enabled"
  }
}

# Refuse every request that is not sent over HTTPS.
data "aws_iam_policy_document" "https_only" {
  for_each = aws_s3_bucket.this

  statement {
    sid     = "DenyInsecureTransport"
    effect  = "Deny"
    actions = ["s3:*"]

    resources = [
      each.value.arn,
      "${each.value.arn}/*",
    ]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "https_only" {
  for_each = aws_s3_bucket.this

  bucket = each.value.id
  policy = data.aws_iam_policy_document.https_only[each.key].json

  depends_on = [aws_s3_bucket_public_access_block.this]
}

# One lifecycle configuration per bucket (S3 allows one). Every bucket clears unfinished uploads after 7 days.
#
# The deploy bucket keeps the last five packages. S3 cannot count objects, so the deploy workflow (A53) writes each
# package under one fixed key, and the bucket is versioned: each upload becomes the current version and the one it
# replaces becomes a noncurrent version. The rule below keeps the 4 newest noncurrent versions and expires older
# ones after a day, so the current package plus 4 earlier ones remain. The deploy role needs no list or delete
# right for this, because the bucket does the removing.
resource "aws_s3_bucket_lifecycle_configuration" "this" {
  for_each = aws_s3_bucket.this

  bucket = each.value.id

  rule {
    id     = "abort-incomplete-uploads"
    status = "Enabled"

    filter {}

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }

  dynamic "rule" {
    for_each = each.key == "deploy" ? [1] : []

    content {
      id     = "keep-last-five-packages"
      status = "Enabled"

      filter {}

      noncurrent_version_expiration {
        newer_noncurrent_versions = 4
        noncurrent_days           = 1
      }
    }
  }

  depends_on = [aws_s3_bucket_versioning.this]
}

# The phone sends a photo straight to the bucket, so the bucket's browser rule lets only a page at the app's own
# address send a PUT (A52b builds the upload link; plan 3.1). Nothing else is allowed from a browser.
resource "aws_s3_bucket_cors_configuration" "photos" {
  bucket = aws_s3_bucket.this["photos"].id

  cors_rule {
    allowed_methods = ["PUT"]
    allowed_origins = [local.app_origin]
    # The headers a phone sends on the presigned PUT, listed one by one (no wildcard). content-length is set by the
    # browser itself and is listed for completeness. A52b may need one more; add it here, not "*".
    allowed_headers = [
      "content-type",
      "content-length",
      "content-md5",
      "if-none-match",
      "x-amz-checksum-sha256",
      "x-amz-sdk-checksum-algorithm",
      "x-amz-content-sha256",
      "x-amz-date",
      "x-amz-security-token",
    ]
    expose_headers  = ["ETag"]
    max_age_seconds = 3000
  }
}
