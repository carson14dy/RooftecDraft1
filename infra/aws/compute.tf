# The server, its disk, its fixed address and the daily snapshots (A52; plan 3.1).

# Canonical's Ubuntu 24.04 (arm64) image, found when the stack is created. Ubuntu 24.04 is kept on purpose: its
# sign-in user is `ubuntu`, which the backup timer names, and its packages hold the backup tool versions CI tests.
data "aws_ami" "ubuntu" {
  most_recent = true
  owners      = ["099720109477"] # Canonical

  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-arm64-server-*"]
  }

  filter {
    name   = "architecture"
    values = ["arm64"]
  }

  filter {
    name   = "virtualization-type"
    values = ["hvm"]
  }
}

resource "aws_instance" "app" {
  ami                    = data.aws_ami.ubuntu.id
  instance_type          = var.instance_type
  subnet_id              = sort(data.aws_subnets.default.ids)[0]
  vpc_security_group_ids = [aws_security_group.web.id]
  iam_instance_profile   = aws_iam_instance_profile.server.name

  # No key pair and no port 22. Systems Manager gives the commands and the browser terminal.
  monitoring = false # detailed monitoring costs extra

  # Go-live: protected against a wrong command. Rehearsal: one destroy removes everything.
  disable_api_termination = !var.rehearsal

  # The first-boot file holds no secret. It runs once, so a later change to it never touches a running server.
  user_data                   = file("${path.module}/cloud-init.yaml")
  user_data_replace_on_change = false

  # Metadata service version 2 only. The hop limit is 2 because the app runs in a container, one hop further
  # than the server itself; with 1 the container cannot reach the server's role (plan 3.1).
  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 2
  }

  # "standard": a busy hour slows down instead of billing extra CPU credits.
  credit_specification {
    cpu_credits = "standard"
  }

  root_block_device {
    volume_type = "gp3"
    volume_size = var.disk_size_gb
    encrypted   = true

    # Go-live: the disk is kept if the server is deleted, until you delete it yourself (tear-down list in the README).
    # Rehearsal: it goes with the server.
    delete_on_termination = var.rehearsal

    # Tagged here as well, so a disk kept after the server is deleted can still be found by tag (README, "Tear-down").
    # The snapshot tag is what the daily schedule looks for, so only a go-live disk carries it.
    tags = merge(
      {
        Name    = "${local.name}-disk"
        Project = "rooftec"
        Stack   = local.stack
      },
      var.rehearsal ? {} : { Snapshot = "rooftec-daily" },
    )
  }

  tags = {
    Name = "${local.name}-app"
  }

  # A newer Ubuntu image never swaps a running server (plan A52), and neither does a changed first-boot file or a
  # different default subnet. A first-boot change reaches a running server only by hand (README, "Day to day").
  lifecycle {
    ignore_changes = [ami, user_data, subnet_id]
  }
}

# The go-live guard. Termination protection and non-empty buckets stop only the server and the buckets; a destroy
# would still delete the address, the roles and their policies, the sign-in link, the snapshot schedule, the budget
# and every bucket setting (including suspending versioning). This resource makes OpenTofu refuse the whole destroy
# plan on a go-live stack. The tear-down list in the README starts by removing it from the state, on purpose.
# A rehearsal stack has none, so its one destroy removes everything.
resource "terraform_data" "go_live_guard" {
  count = var.rehearsal ? 0 : 1

  lifecycle {
    prevent_destroy = true
  }
}

# The fixed public address.
resource "aws_eip" "app" {
  domain = "vpc"

  tags = {
    Name = "${local.name}-address"
  }
}

resource "aws_eip_association" "app" {
  instance_id   = aws_instance.app.id
  allocation_id = aws_eip.app.id
}

# Daily snapshot of the disk at 08:00 UTC (about 3 a.m. in Sioux Falls), 7 kept. Go-live only: a snapshot outlives
# the server and the schedule that made it, so a rehearsal stack, which must leave nothing behind, has none.
resource "aws_dlm_lifecycle_policy" "daily" {
  count = var.rehearsal ? 0 : 1

  description        = "${local.name} daily snapshot of the server disk 7 kept" # AWS allows only [0-9A-Za-z _-]
  execution_role_arn = aws_iam_role.dlm[0].arn
  state              = "ENABLED"

  policy_details {
    resource_types = ["VOLUME"]

    target_tags = {
      Snapshot = "rooftec-daily"
    }

    schedule {
      name = "daily"

      create_rule {
        interval      = 24
        interval_unit = "HOURS"
        times         = ["08:00"]
      }

      retain_rule {
        count = 7
      }

      copy_tags = true
    }
  }
}
