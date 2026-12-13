output "public_ip" {
  description = "IP pública reservada del servidor."
  value       = module.compute.public_ip
}

output "site_url" {
  value = "http://www.${var.domain_name}"
}

output "dns_nameservers" {
  description = "Cargar en NIC Argentina como servidores de nombres del dominio."
  value       = module.dns.nameservers
}

output "os_namespace" {
  description = "Secret OCI_NAMESPACE de GitHub."
  value       = data.oci_objectstorage_namespace.this.namespace
}

output "releases_bucket" {
  description = "Secret OCI_BUCKET de GitHub."
  value       = module.deploy.bucket_name
}

output "ci_user_ocid" {
  description = "Secret OCI_USER_OCID de GitHub (subir luego su API key)."
  value       = module.deploy.ci_user_ocid
}

output "bastion_id" {
  value = try(module.bastion[0].bastion_id, null)
}

output "instance_id" {
  value = module.compute.instance_id
}

output "bastion_db_id" {
  value = try(module.bastion_db[0].bastion_id, null)
}

output "db_instance_id" {
  value = module.database.instance_id
}

output "db_private_ip" {
  description = "IP privada de PostgreSQL (la usa el backend y el tunel de contingencia)."
  value       = module.database.private_ip
}

output "db_name" {
  value = module.database.db_name
}

output "db_user" {
  value = module.database.db_user
}

output "db_password" {
  description = "terraform output -raw db_password"
  value       = module.database.db_password
  sensitive   = true
}

output "backups_bucket" {
  value = local.backups_bucket
}

output "transit_bucket" {
  value = local.transit_bucket
}

output "pc_backup_user_ocid" {
  description = "Usuario IAM de la PC del local (subirle una API key a mano)."
  value       = module.data_protection.backup_reader_user_ocid
}

output "alerts_topic_id" {
  value = module.guardrails.topic_id
}
