variable "compartment_id" {
  type = string
}

variable "project_name" {
  type = string
}

variable "region" {
  type = string
}

variable "subnet_id" {
  type = string
}

variable "nsg_id" {
  type = string
}

variable "web_subnet_cidr" {
  description = "CIDR de la subred web: unico origen permitido en pg_hba y firewall."
  type        = string
}

variable "private_subnet_cidr" {
  description = "CIDR de la subred privada (donde vive el Bastion para SSH)."
  type        = string
}

variable "availability_domain_index" {
  type = number
}

variable "shape" {
  type = string
}

variable "ocpus" {
  type = number
}

variable "memory_in_gbs" {
  type = number
}

variable "boot_volume_size_in_gbs" {
  type = number
}

variable "data_volume_size_in_gbs" {
  type = number
}

variable "ssh_public_key" {
  type = string
}

variable "enable_bastion" {
  type = bool
}

variable "os_namespace" {
  type = string
}

variable "backups_bucket_name" {
  type = string
}

variable "transit_bucket_name" {
  type = string
}

variable "all_bucket_names" {
  type = list(string)
}

variable "storage_free_gb" {
  type = number
}

variable "metrics_namespace" {
  type = string
}

variable "backup_gpg_public_key" {
  type = string
}

variable "db_name" {
  type    = string
  default = "don_antonio"
}

variable "db_user" {
  type    = string
  default = "don_antonio_app"
}
