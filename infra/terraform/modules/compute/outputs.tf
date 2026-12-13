output "instance_id" {
  value = oci_core_instance.web.id
}

output "public_ip" {
  value = oci_core_public_ip.web.ip_address
}

output "private_ip" {
  value = oci_core_instance.web.private_ip
}

output "files_volume_id" {
  value = try(oci_core_volume.files[0].id, null)
}
