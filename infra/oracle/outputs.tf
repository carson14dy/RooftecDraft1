output "public_ip" {
  description = "Public IP of your server. Point your domain's A record here."
  value       = oci_core_instance.app.public_ip
}

output "ssh_command" {
  description = "Log in to the server."
  value       = "ssh ubuntu@${oci_core_instance.app.public_ip}"
}

output "website_url" {
  description = "Your site (HTTP until you set SITE_ADDRESS to a domain)."
  value       = "http://${oci_core_instance.app.public_ip}"
}

output "image_used" {
  description = "OS image the server was created from."
  value       = data.oci_core_images.ubuntu.images[0].display_name
}
