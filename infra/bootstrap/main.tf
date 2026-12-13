# Bootstrap: crea el bucket que guarda el state del resto de la infra.
# Usa state local (un solo recurso, sin secretos). Se ejecuta una unica vez.
variable "region" {
  type = string
}

variable "config_file_profile" {
  type    = string
  default = "DEFAULT"
}

variable "compartment_ocid" {
  type = string
}

variable "state_bucket_name" {
  type    = string
  default = "don-antonio-tfstate"
}

data "oci_objectstorage_namespace" "this" {
  compartment_id = var.compartment_ocid
}

resource "oci_objectstorage_bucket" "tfstate" {
  compartment_id = var.compartment_ocid
  namespace      = data.oci_objectstorage_namespace.this.namespace
  name           = var.state_bucket_name
  access_type    = "NoPublicAccess"
  storage_tier   = "Standard"
  versioning     = "Enabled" # recuperar versiones previas del state

  lifecycle {
    prevent_destroy = true
  }
}

output "backend_config" {
  description = "Contenido para infra/terraform/backend.hcl"
  value       = <<-EOT
    bucket    = "${oci_objectstorage_bucket.tfstate.name}"
    namespace = "${data.oci_objectstorage_namespace.this.namespace}"
    key       = "prod/terraform.tfstate"
    region    = "${var.region}"
  EOT
}
