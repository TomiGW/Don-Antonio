variable "tenancy_ocid" {
  type = string
}

variable "compartment_id" {
  type = string
}

variable "project_name" {
  type = string
}

variable "alert_email" {
  description = "Email que recibe alertas de gasto y de monitoreo."
  type        = string
}

variable "budget_amount" {
  description = "Presupuesto mensual en USD. Cualquier gasto real por encima dispara alertas."
  type        = number
  default     = 1
}

variable "enable_quotas" {
  description = "Crea quotas que impiden salirse del free tier (requiere cuenta Pay-As-You-Go)."
  type        = bool
  default     = true
}

variable "a1_max_ocpus" {
  type    = number
  default = 2
}

variable "a1_max_memory_gbs" {
  type    = number
  default = 12
}

variable "block_storage_max_gbs" {
  type    = number
  default = 200
}

variable "extra_quota_statements" {
  description = "Statements de quota adicionales (ej: zero ... para familias de pago)."
  type        = list(string)
  default     = []
}

variable "metrics_namespace" {
  type    = string
  default = "don_antonio"
}

variable "disk_alarm_pct" {
  type    = number
  default = 70
}

variable "storage_alarm_pct" {
  description = "Uso del cupo gratuito de Object Storage (suma de buckets) que dispara alarma."
  type        = number
  default     = 60
}

variable "backup_max_age_hours" {
  type    = number
  default = 26
}
