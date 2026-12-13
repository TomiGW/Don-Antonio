data "oci_objectstorage_namespace" "this" {
  compartment_id = var.compartment_ocid
}

locals {
  releases_bucket = "${var.project_name}-frontend-releases"
  backups_bucket  = "${var.project_name}-db-backups"
  transit_bucket  = "${var.project_name}-transit"
  all_buckets     = [local.releases_bucket, local.backups_bucket, local.transit_bucket]
  metrics_ns      = "don_antonio"
}

module "network" {
  source = "./modules/network"

  compartment_id      = var.compartment_ocid
  project_name        = var.project_name
  vcn_cidr            = var.vcn_cidr
  public_subnet_cidr  = var.public_subnet_cidr
  private_subnet_cidr = var.private_subnet_cidr
  enable_bastion      = var.enable_bastion
}

module "compute" {
  source = "./modules/compute"

  compartment_id            = var.compartment_ocid
  project_name              = var.project_name
  region                    = var.region
  subnet_id                 = module.network.subnet_id
  nsg_id                    = module.network.nsg_id
  subnet_cidr               = var.public_subnet_cidr
  availability_domain_index = var.availability_domain_index
  shape                     = var.shape
  ocpus                     = var.ocpus
  memory_in_gbs             = var.memory_in_gbs
  boot_volume_size_in_gbs   = var.boot_volume_size_in_gbs
  files_volume_size_in_gbs  = var.files_volume_size_in_gbs
  ssh_public_key            = var.ssh_public_key
  domain_name               = var.domain_name
  os_namespace              = data.oci_objectstorage_namespace.this.namespace
  bucket_name               = local.releases_bucket
  transit_bucket_name       = local.transit_bucket
  all_bucket_names          = local.all_buckets
  storage_free_gb           = var.object_storage_free_gb
  backup_gpg_public_key     = var.backup_gpg_public_key
  metrics_namespace         = local.metrics_ns
  enable_bastion            = var.enable_bastion
}

module "database" {
  source = "./modules/database"

  compartment_id            = var.compartment_ocid
  project_name              = var.project_name
  region                    = var.region
  subnet_id                 = module.network.private_subnet_id
  nsg_id                    = module.network.db_nsg_id
  web_subnet_cidr           = var.public_subnet_cidr
  private_subnet_cidr       = var.private_subnet_cidr
  availability_domain_index = var.availability_domain_index
  shape                     = var.shape
  ocpus                     = var.db_ocpus
  memory_in_gbs             = var.db_memory_in_gbs
  boot_volume_size_in_gbs   = var.boot_volume_size_in_gbs
  data_volume_size_in_gbs   = var.db_data_volume_size_in_gbs
  ssh_public_key            = var.ssh_public_key
  enable_bastion            = var.enable_bastion
  os_namespace              = data.oci_objectstorage_namespace.this.namespace
  backups_bucket_name       = local.backups_bucket
  transit_bucket_name       = local.transit_bucket
  all_bucket_names          = local.all_buckets
  storage_free_gb           = var.object_storage_free_gb
  metrics_namespace         = local.metrics_ns
  backup_gpg_public_key     = var.backup_gpg_public_key
}

module "deploy" {
  source = "./modules/deploy"

  tenancy_ocid   = var.tenancy_ocid
  compartment_id = var.compartment_ocid
  project_name   = var.project_name
  os_namespace   = data.oci_objectstorage_namespace.this.namespace
  bucket_name    = local.releases_bucket
  instance_id    = module.compute.instance_id
}

module "data_protection" {
  source = "./modules/data_protection"

  tenancy_ocid        = var.tenancy_ocid
  compartment_id      = var.compartment_ocid
  project_name        = var.project_name
  region              = var.region
  os_namespace        = data.oci_objectstorage_namespace.this.namespace
  backups_bucket_name = local.backups_bucket
  transit_bucket_name = local.transit_bucket
  web_instance_id     = module.compute.instance_id
  db_instance_id      = module.database.instance_id
  db_volume_id        = module.database.data_volume_id
  enable_files_volume = var.files_volume_size_in_gbs > 0
  files_volume_id     = module.compute.files_volume_id
  metrics_namespace   = local.metrics_ns
}

module "guardrails" {
  source = "./modules/guardrails"

  tenancy_ocid          = var.tenancy_ocid
  compartment_id        = var.compartment_ocid
  project_name          = var.project_name
  alert_email           = var.alert_email
  budget_amount         = var.budget_amount
  enable_quotas         = var.enable_quotas
  block_storage_max_gbs = 200
  metrics_namespace     = local.metrics_ns
  storage_alarm_pct     = 60
}

module "dns" {
  source = "./modules/dns"

  compartment_id = var.compartment_ocid
  domain_name    = var.domain_name
  public_ip      = module.compute.public_ip
}

# Un Bastion por subred: cada uno solo alcanza recursos dentro de su subred destino.
module "bastion" {
  source = "./modules/bastion"
  count  = var.enable_bastion ? 1 : 0

  compartment_id = var.compartment_ocid
  project_name   = "${var.project_name}-web"
  subnet_id      = module.network.subnet_id
  allowed_cidrs  = var.bastion_allowed_cidrs
}

module "bastion_db" {
  source = "./modules/bastion"
  count  = var.enable_bastion ? 1 : 0

  compartment_id = var.compartment_ocid
  project_name   = "${var.project_name}-db"
  subnet_id      = module.network.private_subnet_id
  allowed_cidrs  = var.bastion_allowed_cidrs
}
