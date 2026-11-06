# ---------------------------------------------------------------------------
# Required
# ---------------------------------------------------------------------------

variable "tenancy_ocid" {
  description = "OCID of your tenancy (Profile menu > Tenancy). Resource Manager fills this in for you."
  type        = string
}

variable "region" {
  description = "Your HOME region identifier, e.g. us-chicago-1. Always Free resources only exist in the home region."
  type        = string
}

variable "ssh_public_key" {
  description = "Contents of your SSH public key (e.g. ~/.ssh/id_ed25519.pub). Used to log in as the 'ubuntu' user."
  type        = string
}

# ---------------------------------------------------------------------------
# Optional
# ---------------------------------------------------------------------------

variable "compartment_ocid" {
  description = "Compartment to create everything in. Defaults to the root compartment (the tenancy)."
  type        = string
  default     = ""
}

variable "project_name" {
  description = "Prefix used for resource names."
  type        = string
  default     = "siouxfallsapp"
}

variable "instance_shape" {
  description = "VM.Standard.A1.Flex (Arm, up to 2 OCPU / 12 GB free) or VM.Standard.E2.1.Micro (AMD, 1/8 OCPU / 1 GB, up to 2 free)."
  type        = string
  default     = "VM.Standard.A1.Flex"

  validation {
    condition     = contains(["VM.Standard.A1.Flex", "VM.Standard.E2.1.Micro"], var.instance_shape)
    error_message = "Only the Always Free shapes VM.Standard.A1.Flex and VM.Standard.E2.1.Micro are allowed."
  }
}

variable "instance_ocpus" {
  description = "OCPUs for the A1.Flex shape. Always Free allows 2 OCPUs total across all A1 instances."
  type        = number
  default     = 2

  validation {
    condition     = var.instance_ocpus >= 1 && var.instance_ocpus <= 2
    error_message = "Always Free A1 allows 1-2 OCPUs in total."
  }
}

variable "instance_memory_gb" {
  description = "Memory (GB) for the A1.Flex shape. Always Free allows 12 GB total across all A1 instances."
  type        = number
  default     = 12

  validation {
    condition     = var.instance_memory_gb >= 1 && var.instance_memory_gb <= 12
    error_message = "Always Free A1 allows up to 12 GB of memory in total."
  }
}

variable "boot_volume_size_gb" {
  description = "Boot volume size. Always Free gives 200 GB total across ALL boot + block volumes; minimum is 47 GB."
  type        = number
  default     = 100

  validation {
    condition     = var.boot_volume_size_gb >= 47 && var.boot_volume_size_gb <= 200
    error_message = "Boot volume must be between 47 and 200 GB to stay within Always Free."
  }
}

variable "availability_domain_number" {
  description = "Which availability domain to use (1, 2 or 3). If you get 'Out of host capacity', try another one."
  type        = number
  default     = 1
}

variable "ssh_allowed_cidr" {
  description = "CIDR allowed to reach SSH (port 22). Set to your own IP, e.g. 203.0.113.7/32, to lock it down."
  type        = string
  default     = "0.0.0.0/0"
}

variable "budget_alert_email" {
  description = "If set, creates a $1/month budget that emails you if Oracle ever bills anything. Recommended after upgrading to Pay As You Go."
  type        = string
  default     = ""
}
