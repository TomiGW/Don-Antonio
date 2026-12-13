# ---------------------------------------------------------------------------
# Buckets
# ---------------------------------------------------------------------------
resource "oci_objectstorage_bucket" "backups" {
  compartment_id = var.compartment_id
  namespace      = var.os_namespace
  name           = var.backups_bucket_name
  access_type    = "NoPublicAccess"
  storage_tier   = "Standard"
  versioning     = "Disabled"
}

# Buzon de transito: la PC del local drena y purga. No lleva lifecycle (no se borra nada sin verificar).
resource "oci_objectstorage_bucket" "transit" {
  compartment_id = var.compartment_id
  namespace      = var.os_namespace
  name           = var.transit_bucket_name
  access_type    = "NoPublicAccess"
  storage_tier   = "Standard"
  versioning     = "Disabled"
}

# Object Storage necesita permiso de servicio para ejecutar las reglas de ciclo de vida
resource "oci_identity_policy" "lifecycle_service" {
  compartment_id = var.tenancy_ocid
  name           = "${var.project_name}-objectstorage-lifecycle"
  description    = "Permite al servicio Object Storage aplicar reglas de ciclo de vida"
  statements = [
    "Allow service objectstorage-${var.region} to manage object-family in compartment id ${var.compartment_id}",
  ]
}

resource "oci_objectstorage_object_lifecycle_policy" "backups" {
  namespace = var.os_namespace
  bucket    = oci_objectstorage_bucket.backups.name

  rules {
    name        = "borrar-diarios"
    action      = "DELETE"
    is_enabled  = true
    time_amount = var.daily_retention_days
    time_unit   = "DAYS"
    target      = "objects"

    object_name_filter {
      inclusion_prefixes = ["daily/"]
    }
  }

  rules {
    name        = "borrar-semanales"
    action      = "DELETE"
    is_enabled  = true
    time_amount = var.weekly_retention_days
    time_unit   = "DAYS"
    target      = "objects"

    object_name_filter {
      inclusion_prefixes = ["weekly/"]
    }
  }

  rules {
    name        = "borrar-mensuales"
    action      = "DELETE"
    is_enabled  = true
    time_amount = var.monthly_retention_days
    time_unit   = "DAYS"
    target      = "objects"

    object_name_filter {
      inclusion_prefixes = ["monthly/"]
    }
  }

  depends_on = [oci_identity_policy.lifecycle_service]
}

# ---------------------------------------------------------------------------
# Identidades: las VMs escriben backups / publican metricas por instance principal
# ---------------------------------------------------------------------------
resource "oci_identity_dynamic_group" "db" {
  compartment_id = var.tenancy_ocid
  name           = "${var.project_name}-db-instances"
  description    = "VM de base de datos de ${var.project_name}"
  matching_rule  = "instance.id = '${var.db_instance_id}'"
}

resource "oci_identity_policy" "db" {
  compartment_id = var.tenancy_ocid
  name           = "${var.project_name}-db-backups"
  description    = "La VM db sube backups y publica metricas"
  statements = [
    "Allow dynamic-group ${oci_identity_dynamic_group.db.name} to use objects in compartment id ${var.compartment_id} where target.bucket.name = '${var.backups_bucket_name}'",
    "Allow dynamic-group ${oci_identity_dynamic_group.db.name} to read buckets in compartment id ${var.compartment_id}",
    "Allow dynamic-group ${oci_identity_dynamic_group.db.name} to use metrics in compartment id ${var.compartment_id} where target.metrics.namespace = '${var.metrics_namespace}'",
  ]
}

# La VM web (instance principal ya existente en modulo deploy) necesita ademas: transito + metricas
resource "oci_identity_dynamic_group" "web" {
  compartment_id = var.tenancy_ocid
  name           = "${var.project_name}-web-data-instances"
  description    = "VM web: envia archivos al bucket de transito"
  matching_rule  = "instance.id = '${var.web_instance_id}'"
}

resource "oci_identity_policy" "web" {
  compartment_id = var.tenancy_ocid
  name           = "${var.project_name}-web-transit"
  description    = "La VM web sube archivos cifrados al bucket de transito y publica metricas"
  statements = [
    "Allow dynamic-group ${oci_identity_dynamic_group.web.name} to use objects in compartment id ${var.compartment_id} where target.bucket.name = '${var.transit_bucket_name}'",
    "Allow dynamic-group ${oci_identity_dynamic_group.web.name} to read buckets in compartment id ${var.compartment_id}",
    "Allow dynamic-group ${oci_identity_dynamic_group.web.name} to use metrics in compartment id ${var.compartment_id} where target.metrics.namespace = '${var.metrics_namespace}'",
  ]
}

# ---------------------------------------------------------------------------
# Usuario de la PC del local: lee backups, drena y purga el bucket de transito
# (la API key se sube a mano; no pasa por el state)
# ---------------------------------------------------------------------------
resource "oci_identity_user" "backup_reader" {
  compartment_id = var.tenancy_ocid
  name           = "${var.project_name}-pc-backup"
  description    = "PC del local: copia backups y archivos fuera de la nube"
}

resource "oci_identity_group" "backup_reader" {
  compartment_id = var.tenancy_ocid
  name           = "${var.project_name}-pc-backup-group"
  description    = "Copia de resguardo en la PC del local"
}

resource "oci_identity_user_group_membership" "backup_reader" {
  user_id  = oci_identity_user.backup_reader.id
  group_id = oci_identity_group.backup_reader.id
}

resource "oci_identity_policy" "backup_reader" {
  compartment_id = var.tenancy_ocid
  name           = "${var.project_name}-pc-backup"
  description    = "PC: lectura de backups y gestion (drenado) del bucket de transito"
  statements = [
    "Allow group ${oci_identity_group.backup_reader.name} to read objects in compartment id ${var.compartment_id} where target.bucket.name = '${var.backups_bucket_name}'",
    "Allow group ${oci_identity_group.backup_reader.name} to manage objects in compartment id ${var.compartment_id} where target.bucket.name = '${var.transit_bucket_name}'",
    "Allow group ${oci_identity_group.backup_reader.name} to read buckets in compartment id ${var.compartment_id}",
  ]
}

# ---------------------------------------------------------------------------
# Snapshots de volumenes (semanales). El free tier incluye pocos backups de volumen:
# se retiene 3 (DB) + 2 (archivos) = 5.
# ---------------------------------------------------------------------------
resource "oci_core_volume_backup_policy" "db" {
  compartment_id = var.compartment_id
  display_name   = "${var.project_name}-db-weekly"

  schedules {
    backup_type       = "INCREMENTAL"
    period            = "ONE_WEEK"
    day_of_week       = "SUNDAY"
    hour_of_day       = 6
    offset_type       = "STRUCTURED"
    retention_seconds = var.db_volume_backups_to_keep * 7 * 24 * 3600
    time_zone         = "UTC"
  }
}

resource "oci_core_volume_backup_policy_assignment" "db" {
  asset_id  = var.db_volume_id
  policy_id = oci_core_volume_backup_policy.db.id
}

resource "oci_core_volume_backup_policy" "files" {
  count = var.enable_files_volume ? 1 : 0

  compartment_id = var.compartment_id
  display_name   = "${var.project_name}-files-weekly"

  schedules {
    backup_type       = "INCREMENTAL"
    period            = "ONE_WEEK"
    day_of_week       = "SUNDAY"
    hour_of_day       = 7
    offset_type       = "STRUCTURED"
    retention_seconds = var.files_volume_backups_to_keep * 7 * 24 * 3600
    time_zone         = "UTC"
  }
}

resource "oci_core_volume_backup_policy_assignment" "files" {
  count = var.enable_files_volume ? 1 : 0

  asset_id  = var.files_volume_id
  policy_id = oci_core_volume_backup_policy.files[0].id
}
