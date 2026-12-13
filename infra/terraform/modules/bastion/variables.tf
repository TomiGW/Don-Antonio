variable "compartment_id" {
  type = string
}

variable "project_name" {
  type = string
}

variable "subnet_id" {
  type = string
}

variable "allowed_cidrs" {
  type = list(string)
}
