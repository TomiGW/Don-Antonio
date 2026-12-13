resource "oci_objectstorage_bucket" "releases" {
  compartment_id = var.compartment_id
  namespace      = var.os_namespace
  name           = var.bucket_name
  access_type    = "NoPublicAccess"
  storage_tier   = "Standard"
  versioning     = "Disabled"
}

# --- La VM lee releases con instance principal (sin credenciales en disco) ---
resource "oci_identity_dynamic_group" "web" {
  compartment_id = var.tenancy_ocid
  name           = "${var.project_name}-web-instances"
  description    = "Instancia web de ${var.project_name}"
  matching_rule  = "instance.id = '${var.instance_id}'"
}

resource "oci_identity_policy" "web_read_releases" {
  compartment_id = var.tenancy_ocid
  name           = "${var.project_name}-web-read-releases"
  description    = "La VM web puede leer objetos del bucket de releases"
  statements = [
    "Allow dynamic-group ${oci_identity_dynamic_group.web.name} to read objects in compartment id ${var.compartment_id} where target.bucket.name = '${var.bucket_name}'",
  ]
}

# --- Usuario de CI (GitHub Actions): solo escribe en ese bucket ---
resource "oci_identity_user" "ci" {
  compartment_id = var.tenancy_ocid
  name           = "${var.project_name}-ci-deployer"
  description    = "GitHub Actions: sube releases del frontend"
}

resource "oci_identity_group" "ci" {
  compartment_id = var.tenancy_ocid
  name           = "${var.project_name}-ci-deployers"
  description    = "Usuarios de CI que publican el frontend"
}

resource "oci_identity_user_group_membership" "ci" {
  user_id  = oci_identity_user.ci.id
  group_id = oci_identity_group.ci.id
}

resource "oci_identity_policy" "ci_write_releases" {
  compartment_id = var.tenancy_ocid
  name           = "${var.project_name}-ci-write-releases"
  description    = "CI puede gestionar objetos solo en el bucket de releases"
  statements = [
    "Allow group ${oci_identity_group.ci.name} to manage objects in compartment id ${var.compartment_id} where target.bucket.name = '${var.bucket_name}'",
    "Allow group ${oci_identity_group.ci.name} to read buckets in compartment id ${var.compartment_id} where target.bucket.name = '${var.bucket_name}'",
  ]
}
