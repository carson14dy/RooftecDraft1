# Document emails (A52; plan 3.7, 3.4 item 14). All of this exists only while enable_email is on (A54).
#
# The sending identity is the domain, but the server role may send only from var.sender_address (no-reply@rooftecstudio.com;
# a condition in iam.tf), so another address on the domain cannot send through this role. Its six DNS
# records (3 DKIM, 2 for the bounce name, 1 DMARC) are made only when create_dns_records is on too, because they
# are written into the zone that switch looks up. With enable_email on and create_dns_records off, the identity is
# created and the six records are yours to add by hand; the README lists them.
#
# AWS starts a new sender in a sandbox. Asking for sending access is a form in your own account (plan 3.4 item 14).

resource "aws_sesv2_email_identity" "domain" {
  count = var.enable_email ? 1 : 0

  email_identity = var.domain_name

  dkim_signing_attributes {
    next_signing_key_length = "RSA_2048_BIT"
  }
}

# Bounces come back to bounce.rooftecstudio.com, so SPF lines up with the domain.
resource "aws_sesv2_email_identity_mail_from_attributes" "bounce" {
  count = var.enable_email ? 1 : 0

  email_identity         = aws_sesv2_email_identity.domain[0].email_identity
  mail_from_domain       = "bounce.${var.domain_name}"
  behavior_on_mx_failure = "USE_DEFAULT_VALUE"
}

locals {
  email_records = var.enable_email && var.create_dns_records
}

# Records 1 to 3: DKIM, so a mail server can check the app's signature.
resource "aws_route53_record" "dkim" {
  count = local.email_records ? 3 : 0

  zone_id = data.aws_route53_zone.main[0].zone_id
  name    = "${aws_sesv2_email_identity.domain[0].dkim_signing_attributes[0].tokens[count.index]}._domainkey.${var.domain_name}"
  type    = "CNAME"
  ttl     = 300
  records = ["${aws_sesv2_email_identity.domain[0].dkim_signing_attributes[0].tokens[count.index]}.dkim.amazonses.com"]
}

# Record 4: bounces are received here.
resource "aws_route53_record" "bounce_mx" {
  count = local.email_records ? 1 : 0

  zone_id = data.aws_route53_zone.main[0].zone_id
  name    = "bounce.${var.domain_name}"
  type    = "MX"
  ttl     = 300
  records = ["10 feedback-smtp.${var.region}.amazonses.com"]
}

# Record 5: SPF, which servers may send for the bounce name.
resource "aws_route53_record" "bounce_spf" {
  count = local.email_records ? 1 : 0

  zone_id = data.aws_route53_zone.main[0].zone_id
  name    = "bounce.${var.domain_name}"
  type    = "TXT"
  ttl     = 300
  records = ["v=spf1 include:amazonses.com ~all"]
}

# Record 6: DMARC, at "report only" (p=none) so it cannot block any other mail sent from the domain later.
resource "aws_route53_record" "dmarc" {
  count = local.email_records ? 1 : 0

  zone_id = data.aws_route53_zone.main[0].zone_id
  name    = "_dmarc.${var.domain_name}"
  type    = "TXT"
  ttl     = 300
  records = ["v=DMARC1; p=none;"]
}
