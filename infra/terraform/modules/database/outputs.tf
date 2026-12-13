output "instance_id" {
  value = oci_core_instance.db.id
}

output "private_ip" {
  value = oci_core_instance.db.private_ip
}

output "data_volume_id" {
  value = oci_core_volume.data.id
}

output "db_name" {
  value = var.db_name
}

output "db_user" {
  value = var.db_user
}

output "db_password" {
  description = "Password del rol de la app. Sensible: terraform output -raw db_password"
  value       = random_password.app.result
  sensitive   = true
}
