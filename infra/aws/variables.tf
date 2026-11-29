# The settings of the stack (A52; plan 3.4, 3.7). Copy terraform.tfvars.example to the git-ignored terraform.tfvars.

variable "region" {
  description = "AWS region. Ohio, settled 2026-11-18."
  type        = string
  default     = "us-east-2"
}

variable "instance_type" {
  description = "Server size. The approved pick is t4g.small (2 CPUs, 2 GB, arm64)."
  type        = string
  default     = "t4g.small"
}

variable "disk_size_gb" {
  description = "Size of the one encrypted disk, in GB."
  type        = number
  default     = 40
}

variable "domain_name" {
  description = "The domain whose DNS zone already exists at AWS. The files look it up and never create a zone."
  type        = string
  default     = "rooftecstudio.com"
}

variable "app_name" {
  description = "The app's name in the zone: app.rooftecstudio.com. With rehearsal on, the name is rehearsal instead."
  type        = string
  default     = "app"
}

variable "name_prefix" {
  description = "Prefix of every name this stack makes. Bucket names add the stack and the account number to stay unique."
  type        = string
  default     = "rooftec"
}

variable "alert_email" {
  description = "Where the budget alerts go. Typed into terraform.tfvars on your computer, never committed."
  type        = string

  validation {
    condition     = can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.alert_email))
    error_message = "alert_email must be an email address."
  }
}

variable "sender_address" {
  description = "The one address document emails are sent from. The server role may send only from it."
  type        = string
  default     = "no-reply@rooftecstudio.com"

  validation {
    condition     = endswith(var.sender_address, "@${var.domain_name}")
    error_message = "sender_address must be an address at domain_name."
  }
}

variable "existing_github_oidc_arn" {
  description = "Leave empty to create GitHub's sign-in link. If your account already has one for token.actions.githubusercontent.com, put its ARN here and none is created (an account holds only one)."
  type        = string
  default     = ""
}

variable "budget_limit_usd" {
  description = "Monthly cost budget in US dollars (approved 2026-11-17)."
  type        = number
  default     = 30
}

# Three switches, all off until you turn one on.

variable "rehearsal" {
  description = "On: the two-day rehearsal stack (A53b). One destroy removes everything: no termination protection, the disk goes with the server, buckets are emptied, no snapshot schedule. Off: go-live, where the disk is kept if the server is deleted."
  type        = bool
  default     = false
}

variable "create_dns_records" {
  description = "On: write the app's A record (and the email records, when enable_email is on) into the existing zone."
  type        = bool
  default     = false
}

variable "enable_email" {
  description = "On: the sending identity for document emails and its DNS records, and the server role's right to send from it (A54)."
  type        = bool
  default     = false
}

locals {
  stack = var.rehearsal ? "rehearsal" : "live"

  # app.rooftecstudio.com, or rehearsal.rooftecstudio.com while the rehearsal switch is on (plan 3.7).
  record_name = var.rehearsal ? "rehearsal" : var.app_name
  app_host    = "${local.record_name}.${var.domain_name}"
  app_origin  = "https://${local.app_host}"

  # The first part of every name: rooftec-live, rooftec-rehearsal.
  name = "${var.name_prefix}-${local.stack}"
}
