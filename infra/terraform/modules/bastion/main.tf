resource "oci_bastion_bastion" "this" {
  compartment_id               = var.compartment_id
  bastion_type                 = "STANDARD"
  name                         = "${var.project_name}-bastion"
  target_subnet_id             = var.subnet_id
  client_cidr_block_allow_list = var.allowed_cidrs
  max_session_ttl_in_seconds   = 10800 # 3 h, el maximo
}
