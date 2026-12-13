# Autenticación por API key leída de ~/.oci/config (perfil configurable).
# No se guardan credenciales en el repo ni en variables de Terraform.
provider "oci" {
  region              = var.region
  config_file_profile = var.config_file_profile
}
