data "oci_identity_availability_domains" "this" {
  compartment_id = var.compartment_id
}

locals {
  is_flex = endswith(var.shape, ".Flex")
}

# Imagen más reciente de Oracle Linux 9 compatible con el shape (aarch64 para A1)
data "oci_core_images" "ol9" {
  compartment_id           = var.compartment_id
  operating_system         = "Oracle Linux"
  operating_system_version = "9"
  shape                    = var.shape
  sort_by                  = "TIMECREATED"
  sort_order               = "DESC"
}

resource "oci_core_instance" "web" {
  compartment_id      = var.compartment_id
  availability_domain = data.oci_identity_availability_domains.this.availability_domains[var.availability_domain_index].name
  display_name        = "${var.project_name}-web"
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
    assign_public_ip          = false # la IP pública reservada se asocia aparte
    assign_private_dns_record = true
    hostname_label            = "web"
  }

  instance_options {
    are_legacy_imds_endpoints_disabled = true # solo IMDSv2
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
      domain_name           = var.domain_name
      namespace             = var.os_namespace
      bucket_name           = var.bucket_name
      enable_bastion        = var.enable_bastion
      subnet_cidr           = var.subnet_cidr
      has_files_volume      = var.files_volume_size_in_gbs > 0
      mount_script          = file("${path.module}/../_shared/mount-volume.sh")
      backup_gpg_public_key = var.backup_gpg_public_key
      transit_bucket        = var.transit_bucket_name
      all_buckets           = join(" ", var.all_bucket_names)
      storage_free_gb       = var.storage_free_gb
      ship_threshold_pct    = var.ship_threshold_pct
      metrics_namespace     = var.metrics_namespace
      compartment_id        = var.compartment_id
      region                = var.region
    }))
  }

  lifecycle {
    ignore_changes = [source_details[0].source_id] # no recrear la VM por una imagen más nueva
  }
}

# IP pública reservada: no cambia si se recrea la VM, así el DNS es estable.
data "oci_core_vnic_attachments" "web" {
  compartment_id = var.compartment_id
  instance_id    = oci_core_instance.web.id
}

data "oci_core_private_ips" "web" {
  vnic_id = data.oci_core_vnic_attachments.web.vnic_attachments[0].vnic_id
}

resource "oci_core_public_ip" "web" {
  compartment_id = var.compartment_id
  display_name   = "${var.project_name}-ip"
  lifetime       = "RESERVED"
  private_ip_id  = data.oci_core_private_ips.web.private_ips[0].id
}

# ---------------------------------------------------------------------------
# Volumen de archivos (tickets, fotos). Persiste aunque se recree la VM.
# ---------------------------------------------------------------------------
resource "oci_core_volume" "files" {
  count = var.files_volume_size_in_gbs > 0 ? 1 : 0

  compartment_id      = var.compartment_id
  availability_domain = oci_core_instance.web.availability_domain
  display_name        = "${var.project_name}-files"
  size_in_gbs         = var.files_volume_size_in_gbs

  lifecycle {
    prevent_destroy = true
  }
}

resource "oci_core_volume_attachment" "files" {
  count = var.files_volume_size_in_gbs > 0 ? 1 : 0

  attachment_type = "paravirtualized"
  instance_id     = oci_core_instance.web.id
  volume_id       = oci_core_volume.files[0].id
  device          = "/dev/oracleoci/oraclevdb"
}
