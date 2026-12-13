resource "oci_dns_zone" "this" {
  compartment_id = var.compartment_id
  name           = var.domain_name
  zone_type      = "PRIMARY"
}

resource "oci_dns_rrset" "www" {
  zone_name_or_id = oci_dns_zone.this.id
  domain          = "www.${var.domain_name}"
  rtype           = "A"

  items {
    domain = "www.${var.domain_name}"
    rtype  = "A"
    rdata  = var.public_ip
    ttl    = 300
  }
}

# El apex apunta al mismo server; nginx lo redirige a www.
resource "oci_dns_rrset" "apex" {
  zone_name_or_id = oci_dns_zone.this.id
  domain          = var.domain_name
  rtype           = "A"

  items {
    domain = var.domain_name
    rtype  = "A"
    rdata  = var.public_ip
    ttl    = 300
  }
}
