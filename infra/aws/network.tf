# The default network every AWS account has in Ohio, found by lookup (A52). No VPC, subnet, internet gateway or NAT
# gateway is created: a NAT gateway would cost $32.85 a month for nothing this size needs (plan 3.3, "Never created").

data "aws_vpc" "default" {
  default = true
}

data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }

  filter {
    name   = "default-for-az"
    values = ["true"]
  }
}

# One firewall: the web ports in, everything out. There is no rule for port 22 and no key pair exists; the
# server is reached through AWS Systems Manager (commands and the browser terminal). To add key-based login
# later, that would be one more ingress rule for port 22 from your own address only, on Carson's word (plan 3.4).
resource "aws_security_group" "web" {
  name_prefix = "${local.name}-web-"
  description = "Rooftec web server: HTTP and HTTPS in, everything out"
  vpc_id      = data.aws_vpc.default.id

  ingress {
    description = "HTTP, for the certificate check and the redirect"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTPS"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTP/3"
    from_port   = 443
    to_port     = 443
    protocol    = "udp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    description = "Everything out"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "${local.name}-web"
  }

  lifecycle {
    create_before_destroy = true
  }
}
