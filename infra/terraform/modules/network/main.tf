data "oci_core_services" "all" {
  filter {
    name   = "name"
    values = ["All .* Services In Oracle Services Network"]
    regex  = true
  }
}

locals {
  oci_services = data.oci_core_services.all.services[0]
}

resource "oci_core_vcn" "this" {
  compartment_id = var.compartment_id
  display_name   = "${var.project_name}-vcn"
  cidr_blocks    = [var.vcn_cidr]
  dns_label      = "donantonio"
}

resource "oci_core_internet_gateway" "this" {
  compartment_id = var.compartment_id
  vcn_id         = oci_core_vcn.this.id
  display_name   = "${var.project_name}-igw"
  enabled        = true
}

# Acceso privado a Object Storage y repos de Oracle Linux sin salir a Internet.
resource "oci_core_service_gateway" "this" {
  compartment_id = var.compartment_id
  vcn_id         = oci_core_vcn.this.id
  display_name   = "${var.project_name}-sgw"

  services {
    service_id = local.oci_services.id
  }
}

resource "oci_core_route_table" "public" {
  compartment_id = var.compartment_id
  vcn_id         = oci_core_vcn.this.id
  display_name   = "${var.project_name}-public-rt"

  # Entrada/respuestas de Internet
  route_rules {
    destination       = "0.0.0.0/0"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_internet_gateway.this.id
  }

  # Tráfico a servicios de Oracle por el Service Gateway (más específico que 0.0.0.0/0)
  route_rules {
    destination       = local.oci_services.cidr_block
    destination_type  = "SERVICE_CIDR_BLOCK"
    network_entity_id = oci_core_service_gateway.this.id
  }
}

# La security list por defecto trae SSH/ICMP abiertos a Internet: se vacía.
# Toda la política de red vive en el NSG de abajo.
resource "oci_core_default_security_list" "locked" {
  manage_default_resource_id = oci_core_vcn.this.default_security_list_id
  display_name               = "${var.project_name}-default-sl-vacia"
}

resource "oci_core_subnet" "public" {
  compartment_id             = var.compartment_id
  vcn_id                     = oci_core_vcn.this.id
  display_name               = "${var.project_name}-public"
  cidr_block                 = var.public_subnet_cidr
  dns_label                  = "public"
  route_table_id             = oci_core_route_table.public.id
  security_list_ids          = [oci_core_default_security_list.locked.id]
  prohibit_public_ip_on_vnic = false
}

resource "oci_core_network_security_group" "web" {
  compartment_id = var.compartment_id
  vcn_id         = oci_core_vcn.this.id
  display_name   = "${var.project_name}-web-nsg"
}

# ---- INGRESS -------------------------------------------------------------
# Única entrada desde Internet: HTTP/80.
resource "oci_core_network_security_group_security_rule" "in_http" {
  network_security_group_id = oci_core_network_security_group.web.id
  direction                 = "INGRESS"
  protocol                  = "6" # TCP
  source                    = "0.0.0.0/0"
  source_type               = "CIDR_BLOCK"
  description               = "HTTP publico"

  tcp_options {
    destination_port_range {
      min = 80
      max = 80
    }
  }
}

# SSH solo desde la propia subred (donde vive la interfaz del Bastion), nunca desde Internet.
resource "oci_core_network_security_group_security_rule" "in_ssh_bastion" {
  count = var.enable_bastion ? 1 : 0

  network_security_group_id = oci_core_network_security_group.web.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = var.public_subnet_cidr
  source_type               = "CIDR_BLOCK"
  description               = "SSH solo desde Bastion (subred)"

  tcp_options {
    destination_port_range {
      min = 22
      max = 22
    }
  }
}

# ---- EGRESS --------------------------------------------------------------
# El servidor no inicia conexiones a Internet. Las respuestas HTTP salen por
# el estado de la conexion entrante (reglas stateful).

# Object Storage + repos de Oracle Linux + Cloud Agent, via Service Gateway
resource "oci_core_network_security_group_security_rule" "out_oci_services" {
  network_security_group_id = oci_core_network_security_group.web.id
  direction                 = "EGRESS"
  protocol                  = "6"
  destination               = local.oci_services.cidr_block
  destination_type          = "SERVICE_CIDR_BLOCK"
  description               = "HTTPS a servicios de Oracle (Service Gateway)"

  tcp_options {
    destination_port_range {
      min = 443
      max = 443
    }
  }
}

# Servicios link-local de OCI: metadata (cloud-init), resolver DNS y NTP
resource "oci_core_network_security_group_security_rule" "out_link_local_tcp" {
  for_each = { dns = 53, metadata = 80 }

  network_security_group_id = oci_core_network_security_group.web.id
  direction                 = "EGRESS"
  protocol                  = "6"
  destination               = "169.254.169.254/32"
  destination_type          = "CIDR_BLOCK"
  description               = "link-local OCI: ${each.key}"

  tcp_options {
    destination_port_range {
      min = each.value
      max = each.value
    }
  }
}

resource "oci_core_network_security_group_security_rule" "out_link_local_udp" {
  for_each = { dns = 53, ntp = 123 }

  network_security_group_id = oci_core_network_security_group.web.id
  direction                 = "EGRESS"
  protocol                  = "17" # UDP
  destination               = "169.254.169.254/32"
  destination_type          = "CIDR_BLOCK"
  description               = "link-local OCI: ${each.key}"

  udp_options {
    destination_port_range {
      min = each.value
      max = each.value
    }
  }
}

# ===========================================================================
# Capa de datos: subred privada (sin IGW ni NAT; solo Service Gateway)
# ===========================================================================
resource "oci_core_route_table" "private" {
  compartment_id = var.compartment_id
  vcn_id         = oci_core_vcn.this.id
  display_name   = "${var.project_name}-private-rt"

  route_rules {
    destination       = local.oci_services.cidr_block
    destination_type  = "SERVICE_CIDR_BLOCK"
    network_entity_id = oci_core_service_gateway.this.id
  }
}

resource "oci_core_subnet" "private" {
  compartment_id             = var.compartment_id
  vcn_id                     = oci_core_vcn.this.id
  display_name               = "${var.project_name}-private-db"
  cidr_block                 = var.private_subnet_cidr
  dns_label                  = "db"
  route_table_id             = oci_core_route_table.private.id
  security_list_ids          = [oci_core_default_security_list.locked.id]
  prohibit_public_ip_on_vnic = true
}

resource "oci_core_network_security_group" "db" {
  compartment_id = var.compartment_id
  vcn_id         = oci_core_vcn.this.id
  display_name   = "${var.project_name}-db-nsg"
}

# PostgreSQL: solo desde el NSG del servidor web
resource "oci_core_network_security_group_security_rule" "db_in_postgres" {
  network_security_group_id = oci_core_network_security_group.db.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = oci_core_network_security_group.web.id
  source_type               = "NETWORK_SECURITY_GROUP"
  description               = "PostgreSQL desde el servidor web"

  tcp_options {
    destination_port_range {
      min = 5432
      max = 5432
    }
  }
}

# SSH / port-forward solo desde el Bastion (vive en la subred privada)
resource "oci_core_network_security_group_security_rule" "db_in_ssh_bastion" {
  count = var.enable_bastion ? 1 : 0

  network_security_group_id = oci_core_network_security_group.db.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = var.private_subnet_cidr
  source_type               = "CIDR_BLOCK"
  description               = "SSH solo desde Bastion (subred privada)"

  tcp_options {
    destination_port_range {
      min = 22
      max = 22
    }
  }
}

# La web debe poder abrir conexiones hacia la base (su egress esta restringido)
resource "oci_core_network_security_group_security_rule" "web_out_postgres" {
  network_security_group_id = oci_core_network_security_group.web.id
  direction                 = "EGRESS"
  protocol                  = "6"
  destination               = oci_core_network_security_group.db.id
  destination_type          = "NETWORK_SECURITY_GROUP"
  description               = "PostgreSQL hacia la base"

  tcp_options {
    destination_port_range {
      min = 5432
      max = 5432
    }
  }
}

# Egress de la base: igual que la web, solo servicios OCI + link-local
resource "oci_core_network_security_group_security_rule" "db_out_oci_services" {
  network_security_group_id = oci_core_network_security_group.db.id
  direction                 = "EGRESS"
  protocol                  = "6"
  destination               = local.oci_services.cidr_block
  destination_type          = "SERVICE_CIDR_BLOCK"
  description               = "HTTPS a servicios de Oracle (Service Gateway)"

  tcp_options {
    destination_port_range {
      min = 443
      max = 443
    }
  }
}

resource "oci_core_network_security_group_security_rule" "db_out_link_local_tcp" {
  for_each = { dns = 53, metadata = 80 }

  network_security_group_id = oci_core_network_security_group.db.id
  direction                 = "EGRESS"
  protocol                  = "6"
  destination               = "169.254.169.254/32"
  destination_type          = "CIDR_BLOCK"
  description               = "link-local OCI: ${each.key}"

  tcp_options {
    destination_port_range {
      min = each.value
      max = each.value
    }
  }
}

resource "oci_core_network_security_group_security_rule" "db_out_link_local_udp" {
  for_each = { dns = 53, ntp = 123 }

  network_security_group_id = oci_core_network_security_group.db.id
  direction                 = "EGRESS"
  protocol                  = "17"
  destination               = "169.254.169.254/32"
  destination_type          = "CIDR_BLOCK"
  description               = "link-local OCI: ${each.key}"

  udp_options {
    destination_port_range {
      min = each.value
      max = each.value
    }
  }
}
