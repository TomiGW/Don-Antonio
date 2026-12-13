variable "tenancy_ocid" {
  type = string
}

variable "compartment_id" {
  type = string
}

variable "project_name" {
  type = string
}

variable "region" {
  type = string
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

variable "web_instance_id" {
  type = string
}

variable "db_instance_id" {
  type = string
}

variable "db_volume_id" {
  type = string
}

variable "enable_files_volume" {
  type = bool
}

variable "files_volume_id" {
  type    = string
  default = null
}

variable "metrics_namespace" {
  type = string
}

variable "db_volume_backups_to_keep" {
  description = "Snapshots semanales a conservar del volumen de la DB."
  type        = number
  default     = 3
}

variable "files_volume_backups_to_keep" {
  description = "Snapshots semanales a conservar del volumen de archivos (el free tier incluye ~5 backups de volumen en total)."
  type        = number
  default     = 2
}

variable "daily_retention_days" {
  type    = number
  default = 14
}

variable "weekly_retention_days" {
  type    = number
  default = 56
}

variable "monthly_retention_days" {
  type    = number
  default = 365
}
