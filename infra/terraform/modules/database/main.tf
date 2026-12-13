data "oci_identity_availability_domains" "this" {
  compartment_id = var.compartment_id
}

locals {
  is_flex = endswith(var.shape, ".Flex")
}

data "oci_core_images" "ol9" {
  compartment_id           = var.compartment_id
  operating_system         = "Oracle Linux"
  operating_system_version = "9"
  shape                    = var.shape
  sort_by                  = "TIMECREATED"
  sort_order               = "DESC"
}

# Password del rol de la aplicacion. Queda en el state (remoto, privado y versionado)
# y en el user_data de la VM (solo legible desde la propia VM via IMDSv2).
resource "random_password" "app" {
  length  = 32
  special = false
}

resource "oci_core_instance" "db" {
  compartment_id      = var.compartment_id
  availability_domain = data.oci_identity_availability_domains.this.availability_domains[var.availability_domain_index].name
  display_name        = "${var.project_name}-db"
  shape               = var.shape

  dynamic "shape_config" {
    for_each = local.is_flex ? [1] : []
    content {
      ocpus         = var.ocpus
      memory_in_gbs = var.memory_in_gbs
    }
  }

  source_details {
    source_type             = "image"
    source_id               = data.oci_core_images.ol9.images[0].id
    boot_volume_size_in_gbs = var.boot_volume_size_in_gbs
  }

  create_vnic_details {
    subnet_id                 = var.subnet_id
    nsg_ids                   = [var.nsg_id]
    assign_public_ip          = false # sin IP publica: solo alcanzable desde la web y el Bastion
    assign_private_dns_record = true
    hostname_label            = "db"
  }

  instance_options {
    are_legacy_imds_endpoints_disabled = true
  }

  agent_config {
    are_all_plugins_disabled = false
    is_management_disabled   = false
    is_monitoring_disabled   = false

    plugins_config {
      name          = "Bastion"
      desired_state = "ENABLED"
    }
  }

  metadata = {
    ssh_authorized_keys = var.ssh_public_key
    user_data = base64encode(templatefile("${path.module}/cloud-init.yaml.tftpl", {
      project_name          = var.project_name
      mount_script          = file("${path.module}/../_shared/mount-volume.sh")
      web_subnet_cidr       = var.web_subnet_cidr
      private_subnet_cidr   = var.private_subnet_cidr
      enable_bastion        = var.enable_bastion
      db_name               = var.db_name
      db_user               = var.db_user
      db_password           = random_password.app.result
      namespace             = var.os_namespace
      backups_bucket        = var.backups_bucket_name
      transit_bucket        = var.transit_bucket_name
      all_buckets           = join(" ", var.all_bucket_names)
      storage_free_gb       = var.storage_free_gb
      metrics_namespace     = var.metrics_namespace
      compartment_id        = var.compartment_id
      region                = var.region
      backup_gpg_public_key = var.backup_gpg_public_key
    }))
  }

  lifecycle {
    ignore_changes = [source_details[0].source_id]
  }
}

# Volumen de datos: PGDATA vive aca, asi sobrevive si se recrea la VM.
resource "oci_core_volume" "data" {
  compartment_id      = var.compartment_id
  availability_domain = oci_core_instance.db.availability_domain
  display_name        = "${var.project_name}-db-data"
  size_in_gbs         = var.data_volume_size_in_gbs

  lifecycle {
    prevent_destroy = true
  }
}

resource "oci_core_volume_attachment" "data" {
  attachment_type = "paravirtualized"
  instance_id     = oci_core_instance.db.id
  volume_id       = oci_core_volume.data.id
  device          = "/dev/oracleoci/oraclevdb"
}
