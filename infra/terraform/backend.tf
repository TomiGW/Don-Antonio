# State remoto en OCI Object Storage (backend nativo, con locking).
# Los valores van en backend.hcl (ver backend.hcl.example):
#   terraform init -backend-config=backend.hcl
terraform {
  backend "oci" {}
}
