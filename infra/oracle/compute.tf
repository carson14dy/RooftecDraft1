data "oci_identity_availability_domains" "ads" {
  compartment_id = var.tenancy_ocid
}

# Latest Canonical Ubuntu 24.04 image that matches the chosen shape
# (aarch64 for A1.Flex, x86_64 for E2.1.Micro).
data "oci_core_images" "ubuntu" {
  compartment_id           = local.compartment_id
  operating_system         = "Canonical Ubuntu"
  operating_system_version = "24.04"
  shape                    = var.instance_shape
  sort_by                  = "TIMECREATED"
  sort_order               = "DESC"
}

locals {
  is_flex_shape = length(regexall("Flex$", var.instance_shape)) > 0
  ad_count      = length(data.oci_identity_availability_domains.ads.availability_domains)
  ad_index      = min(var.availability_domain_number, local.ad_count) - 1
}

resource "oci_core_instance" "app" {
  compartment_id      = local.compartment_id
  availability_domain = data.oci_identity_availability_domains.ads.availability_domains[local.ad_index].name
  display_name        = "${var.project_name}-server"
  shape               = var.instance_shape

  dynamic "shape_config" {
    for_each = local.is_flex_shape ? [1] : []
    content {
      ocpus         = var.instance_ocpus
      memory_in_gbs = var.instance_memory_gb
    }
  }

  source_details {
    source_type             = "image"
    source_id               = data.oci_core_images.ubuntu.images[0].id
    boot_volume_size_in_gbs = var.boot_volume_size_gb
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.public.id
    assign_public_ip = true
    hostname_label   = local.dns_label
  }

  metadata = {
    ssh_authorized_keys = trimspace(var.ssh_public_key)
    user_data           = base64encode(file("${path.module}/cloud-init.yaml"))
  }

  # Don't leave an orphaned boot volume eating into the 200 GB free storage on destroy.
  preserve_boot_volume = false

  lifecycle {
    # New Ubuntu image releases and edits to cloud-init should not rebuild a running server.
    ignore_changes = [
      source_details[0].source_id,
      metadata,
    ]
  }
}
