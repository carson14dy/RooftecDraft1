terraform {
  # 1.2+ keeps this compatible with OCI Resource Manager as well as local Terraform/OpenTofu.
  required_version = ">= 1.2"

  required_providers {
    oci = {
      source  = "oracle/oci"
      version = ">= 6.0.0"
    }
  }
}

# Auth:
# - OCI Resource Manager injects credentials automatically.
# - Locally, the provider reads the [DEFAULT] profile in ~/.oci/config
#   (create it with `oci setup config`). Set OCI_CLI_PROFILE / TF_VAR_* to override.
provider "oci" {
  region = var.region
}
