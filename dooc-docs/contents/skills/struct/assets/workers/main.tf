terraform {
  required_version = ">= 1.4.0"
}

locals {
  pool = jsondecode(file("${path.module}/preview.pool"))
}

resource "terraform_data" "worker" {
  count = local.pool.replicas
  input = "${local.pool.name}-${count.index + 1}"
}
