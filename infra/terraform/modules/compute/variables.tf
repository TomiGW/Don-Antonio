variable "compartment_id" {
  type = string
}

variable "project_name" {
  type = string
}

variable "subnet_id" {
  type = string
}

variable "nsg_id" {
  type = string
}

variable "subnet_cidr" {
  type = string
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

variable "ssh_public_key" {
  type = string
}

variable "domain_name" {
  type = string
}

variable "os_namespace" {
  type = string
}

variable "bucket_name" {
  type = string
}

variable "enable_bastion" {
  type = bool
}

variable "files_volume_size_in_gbs" {
  description = "Block volume para tickets/fotos (0 = sin volumen)."
  type        = number
}

variable "backup_gpg_public_key" {
  description = "Clave publica GPG (armored) con la que se cifran dumps y archivos."
  type        = string
}

variable "transit_bucket_name" {
  type = string
}

variable "all_bucket_names" {
  description = "Todos los buckets, para calcular el uso del cupo gratuito."
  type        = list(string)
}

variable "storage_free_gb" {
  type = number
}

variable "ship_threshold_pct" {
  type    = number
  default = 70
}

variable "metrics_namespace" {
  type = string
}

variable "region" {
  type = string
}
