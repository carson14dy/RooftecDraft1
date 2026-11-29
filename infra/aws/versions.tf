# OpenTofu and its AWS provider, pinned (A52; plan 3.1, 3.5).
#
# Checked with OpenTofu 1.13.10 and the AWS provider 6.74.0 (the newest in OpenTofu's registry on 2026-11-29).
# Both are MPL-2.0 and run only on your own computer and in the CI setup-file job; nothing of them ships in the app.
# The provider is pinned exactly, and .terraform.lock.hcl holds its hashes for five platforms: linux_amd64, linux_arm64,
# darwin_amd64, darwin_arm64 and windows_amd64.
terraform {
  required_version = ">= 1.13.10, < 1.14.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "= 6.74.0"
    }
  }
}

provider "aws" {
  # us-east-2 (Ohio), Carson's correction of 2026-11-18. The region is a variable so the plan can name it once.
  region = var.region

  # Every resource that can carry a tag gets these two, so a lost state file can be rebuilt by tag (README, "Lost state").
  default_tags {
    tags = {
      Project = "rooftec"
      Stack   = local.stack
    }
  }
}
