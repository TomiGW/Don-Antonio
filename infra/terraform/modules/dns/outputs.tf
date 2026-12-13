output "nameservers" {
  description = "Cargar estos NS en NIC Argentina para delegar el dominio."
  value       = [for ns in oci_dns_zone.this.nameservers : ns.hostname]
}
