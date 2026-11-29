# DNS (A52; plan 3.7). The zone for rooftecstudio.com already exists at AWS (its $0.50 a month is already on your bill).
# It is found by lookup and never created: a second zone would cost $0.50 a month and answer nobody.
# The lookup itself runs only when create_dns_records is on, so a plan with the switch off never touches the zone.

data "aws_route53_zone" "main" {
  count = var.create_dns_records ? 1 : 0

  name         = var.domain_name
  private_zone = false
}

# app.rooftecstudio.com, or rehearsal.rooftecstudio.com while the rehearsal switch is on, to the fixed address.
resource "aws_route53_record" "app" {
  count = var.create_dns_records ? 1 : 0

  zone_id = data.aws_route53_zone.main[0].zone_id
  name    = local.app_host
  type    = "A"
  ttl     = 300
  records = [aws_eip.app.public_ip]
}
