# Roles (A52; plan 3.1, 3.5). Least privilege. No IAM user and no access key exists anywhere in these files:
# the server uses its role, and GitHub signs in with a short-lived token.

# ---------------------------------------------------------------------------------------------------------------
# The server's role. Every container on the server can ask for it, which is why it holds nothing more than this.
# ---------------------------------------------------------------------------------------------------------------

data "aws_iam_policy_document" "ec2_trust" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "server" {
  name               = "${local.name}-server"
  assume_role_policy = data.aws_iam_policy_document.ec2_trust.json
}

resource "aws_iam_instance_profile" "server" {
  name = "${local.name}-server"
  role = aws_iam_role.server.name
}

data "aws_iam_policy_document" "server" {
  # Photos: put and get. No delete.
  statement {
    sid       = "PhotosPutGet"
    effect    = "Allow"
    actions   = ["s3:PutObject", "s3:GetObject"]
    resources = ["${aws_s3_bucket.this["photos"].arn}/*"]
  }

  # Photos: list, limited to the companies/ folder, so that a missing photo answers 404 and not 403
  # (Carson, 2026-11-29). The bucket, not its objects.
  statement {
    sid       = "PhotosList"
    effect    = "Allow"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.this["photos"].arn]

    condition {
      # IfExists: HeadObject on a missing key carries no s3:prefix, and must still get 404, not 403.
      test     = "StringLikeIfExists"
      variable = "s3:prefix"
      values   = ["companies/*"]
    }
  }

  # Backups: add, read and list. No delete.
  statement {
    sid       = "BackupsPutGet"
    effect    = "Allow"
    actions   = ["s3:PutObject", "s3:GetObject"]
    resources = ["${aws_s3_bucket.this["backups"].arn}/*"]
  }

  statement {
    sid       = "BackupsList"
    effect    = "Allow"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.this["backups"].arn]
  }

  # The deploy package: get.
  statement {
    sid       = "DeployGet"
    effect    = "Allow"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.this["deploy"].arn}/*"]
  }
}

resource "aws_iam_role_policy" "server" {
  name   = "${local.name}-server-buckets"
  role   = aws_iam_role.server.id
  policy = data.aws_iam_policy_document.server.json
}

# Commands and the browser terminal through AWS Systems Manager (AWS's own managed policy; no key pair, no port 22).
resource "aws_iam_role_policy_attachment" "server_ssm" {
  role       = aws_iam_role.server.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

# Mail from the one sending identity and the one sender address, and only while enable_email is on (A54).
data "aws_iam_policy_document" "server_email" {
  count = var.enable_email ? 1 : 0

  statement {
    sid       = "SendFromTheOneIdentity"
    effect    = "Allow"
    actions   = ["ses:SendEmail", "ses:SendRawEmail"]
    resources = [aws_sesv2_email_identity.domain[0].arn]

    condition {
      test     = "StringEquals"
      variable = "ses:FromAddress"
      values   = [var.sender_address]
    }
  }
}

resource "aws_iam_role_policy" "server_email" {
  count = var.enable_email ? 1 : 0

  name   = "${local.name}-server-email"
  role   = aws_iam_role.server.id
  policy = data.aws_iam_policy_document.server_email[0].json
}

# ---------------------------------------------------------------------------------------------------------------
# GitHub's sign-in link and the deploy role. Only the main branch of this one repository can take the role.
# ---------------------------------------------------------------------------------------------------------------

# One per account. If your account already has one for GitHub, set existing_github_oidc_arn and none is made here.
resource "aws_iam_openid_connect_provider" "github" {
  count = var.existing_github_oidc_arn == "" ? 1 : 0

  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

locals {
  github_oidc_arn = var.existing_github_oidc_arn != "" ? var.existing_github_oidc_arn : aws_iam_openid_connect_provider.github[0].arn
}

data "aws_iam_policy_document" "github_trust" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [local.github_oidc_arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:carson14dy@295004403/RooftecDraft1@1441473622:ref:refs/heads/main"]
    }
  }
}

resource "aws_iam_role" "deploy" {
  name                 = "${local.name}-deploy"
  assume_role_policy   = data.aws_iam_policy_document.github_trust.json
  max_session_duration = 3600
}

data "aws_iam_policy_document" "deploy" {
  # The deploy package: put only. The bucket's own rule removes old versions (storage.tf), so no delete right is needed.
  statement {
    sid       = "PackageObjects"
    effect    = "Allow"
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.this["deploy"].arn}/*"]
  }

  # One command to this one server, with the one document that runs a shell script.
  statement {
    sid     = "SendCommandToTheServer"
    effect  = "Allow"
    actions = ["ssm:SendCommand"]

    resources = [
      aws_instance.app.arn,
      "arn:aws:ssm:${var.region}::document/AWS-RunShellScript",
    ]
  }

  # Read the command's result. These two calls do not take a resource.
  statement {
    sid       = "ReadCommandResult"
    effect    = "Allow"
    actions   = ["ssm:GetCommandInvocation", "ssm:ListCommandInvocations"]
    resources = ["*"]
  }
}

resource "aws_iam_role_policy" "deploy" {
  name   = "${local.name}-deploy"
  role   = aws_iam_role.deploy.id
  policy = data.aws_iam_policy_document.deploy.json
}

# ---------------------------------------------------------------------------------------------------------------
# The snapshot schedule's own small role (the service needs one to make and delete snapshots). Go-live only.
# ---------------------------------------------------------------------------------------------------------------

data "aws_iam_policy_document" "dlm_trust" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["dlm.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

resource "aws_iam_role" "dlm" {
  count = var.rehearsal ? 0 : 1

  name               = "${local.name}-snapshots"
  assume_role_policy = data.aws_iam_policy_document.dlm_trust.json
}

data "aws_iam_policy_document" "dlm" {
  count = var.rehearsal ? 0 : 1

  statement {
    sid    = "Snapshots"
    effect = "Allow"
    actions = [
      "ec2:CreateSnapshot",
      "ec2:CreateSnapshots",
      "ec2:DeleteSnapshot",
      "ec2:DescribeInstances",
      "ec2:DescribeVolumes",
      "ec2:DescribeSnapshots",
    ]
    resources = ["*"]
  }

  statement {
    sid       = "SnapshotTags"
    effect    = "Allow"
    actions   = ["ec2:CreateTags", "ec2:DeleteTags"]
    resources = ["arn:aws:ec2:*::snapshot/*"]
  }
}

resource "aws_iam_role_policy" "dlm" {
  count = var.rehearsal ? 0 : 1

  name   = "${local.name}-snapshots"
  role   = aws_iam_role.dlm[0].id
  policy = data.aws_iam_policy_document.dlm[0].json
}
