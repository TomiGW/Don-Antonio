variable "region" {
  description = "Región de OCI (debe ser la home region para usar Always Free). Ej: sa-santiago-1, us-ashburn-1."
  type        = string
}

variable "config_file_profile" {
  description = "Perfil de ~/.oci/config a usar."
  type        = string
  default     = "DEFAULT"
}

variable "tenancy_ocid" {
  description = "OCID del tenancy (donde se crean dynamic group, usuario CI y policies)."
  type        = string
}

variable "compartment_ocid" {
  description = "OCID del compartment donde se crean los recursos."
  type        = string
}

variable "project_name" {
  description = "Prefijo para nombrar recursos."
  type        = string
  default     = "don-antonio"
}

variable "domain_name" {
  description = "Dominio raíz. El sitio se sirve en www.<domain_name>."
  type        = string
  default     = "donantonio.com.ar"
}

variable "ssh_public_key" {
  description = "Clave SSH pública para el usuario opc (se usa a través del Bastion)."
  type        = string
}

variable "availability_domain_index" {
  description = "Índice del AD (0, 1, 2). Útil si A1 devuelve 'Out of host capacity'."
  type        = number
  default     = 0
}

variable "shape" {
  description = "Shape Always Free: VM.Standard.A1.Flex (ARM) o VM.Standard.E2.1.Micro (x86)."
  type        = string
  default     = "VM.Standard.A1.Flex"
}

variable "ocpus" {
  description = "OCPUs (solo shapes Flex). Free tier A1: 2 en total (1.500 OCPU-h/mes)."
  type        = number
  default     = 1
}

variable "memory_in_gbs" {
  description = "Memoria en GB (solo shapes Flex). Free tier A1: 12 en total (9.000 GB-h/mes)."
  type        = number
  default     = 6
}

variable "boot_volume_size_in_gbs" {
  description = "Disco de arranque de cada VM. Minimo permitido por OCI: 47 GB. Free tier: 200 GB entre discos de arranque y volumenes."
  type        = number
  default     = 47
}

variable "vcn_cidr" {
  type    = string
  default = "10.0.0.0/16"
}

variable "public_subnet_cidr" {
  type    = string
  default = "10.0.0.0/24"
}

variable "enable_bastion" {
  description = "Crea el OCI Bastion y la regla tcp/22 acotada a la subred. Con false, el servidor queda sin acceso administrativo."
  type        = bool
  default     = true
}

variable "bastion_allowed_cidrs" {
  description = "CIDRs desde los que se pueden crear sesiones de Bastion (tu IP pública, ej: 203.0.113.10/32)."
  type        = list(string)
  default     = []
}

variable "private_subnet_cidr" {
  description = "Subred privada de la base de datos (sin IP publica)."
  type        = string
  default     = "10.0.1.0/24"
}

variable "db_ocpus" {
  type    = number
  default = 1
}

variable "db_memory_in_gbs" {
  type    = number
  default = 6
}

variable "db_data_volume_size_in_gbs" {
  description = "Volumen de PGDATA. Free tier total 200 GB: 2 discos de 47 + datos + archivos deben sumar <= 200."
  type        = number
  default     = 30
}

variable "files_volume_size_in_gbs" {
  description = "Volumen de tickets/fotos en la VM web (0 = sin volumen)."
  type        = number
  default     = 70
}

variable "backup_gpg_public_key" {
  description = "Clave publica GPG (armored) del dueño. Cifra dumps y archivos; la privada se guarda offline. Ver infra/README.md."
  type        = string

  validation {
    condition     = can(regex("BEGIN PGP PUBLIC KEY BLOCK", var.backup_gpg_public_key))
    error_message = "backup_gpg_public_key debe ser una clave publica GPG en formato armored."
  }
}

variable "alert_email" {
  description = "Email para alertas de gasto y monitoreo."
  type        = string
}

variable "budget_amount" {
  description = "Presupuesto mensual en USD (alertas de gasto)."
  type        = number
  default     = 1
}

variable "enable_quotas" {
  description = "Quotas que impiden salirse del free tier (requiere Pay-As-You-Go)."
  type        = bool
  default     = true
}

variable "object_storage_free_gb" {
  description = "Cupo gratuito de Object Storage (suma de todos los buckets). Verificar en la consola."
  type        = number
  default     = 20
}
