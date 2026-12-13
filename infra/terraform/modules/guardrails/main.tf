# ---------------------------------------------------------------------------
# Notificaciones (email). OCI envía un mail de confirmación a alert_email:
# hay que aceptarlo para recibir alertas.
# ---------------------------------------------------------------------------
resource "oci_ons_notification_topic" "alerts" {
  compartment_id = var.compartment_id
  name           = "${var.project_name}-alerts"
  description    = "Alertas de monitoreo de ${var.project_name}"
}

resource "oci_ons_subscription" "email" {
  compartment_id = var.compartment_id
  topic_id       = oci_ons_notification_topic.alerts.id
  protocol       = "EMAIL"
  endpoint       = var.alert_email
}

# ---------------------------------------------------------------------------
# Budget: avisa por gasto real y previsto. Es solo aviso; el freno son las quotas.
# ---------------------------------------------------------------------------
resource "oci_budget_budget" "monthly" {
  compartment_id = var.tenancy_ocid
  amount         = var.budget_amount
  reset_period   = "MONTHLY"
  display_name   = "${var.project_name}-budget"
  description    = "Alerta temprana de gasto (objetivo: USD 0)"
  target_type    = "COMPARTMENT"
  targets        = [var.compartment_id]
}

resource "oci_budget_alert_rule" "actual" {
  for_each = toset(["50", "90", "100"])

  budget_id      = oci_budget_budget.monthly.id
  display_name   = "gasto-real-${each.key}pct"
  type           = "ACTUAL"
  threshold      = tonumber(each.key)
  threshold_type = "PERCENTAGE"
  recipients     = var.alert_email
  message        = "Gasto REAL de ${var.project_name} llego al ${each.key}% del presupuesto de USD ${var.budget_amount}. Revisar recursos fuera del free tier."
}

resource "oci_budget_alert_rule" "forecast" {
  budget_id      = oci_budget_budget.monthly.id
  display_name   = "gasto-previsto-100pct"
  type           = "FORECAST"
  threshold      = 100
  threshold_type = "PERCENTAGE"
  recipients     = var.alert_email
  message        = "El gasto PREVISTO de ${var.project_name} superara el presupuesto de USD ${var.budget_amount} este mes."
}

# ---------------------------------------------------------------------------
# Quotas: tope duro para no salirse del free tier (Always Free A1 + 200 GB).
# Si Oracle rechaza la sintaxis en tu tenancy: enable_quotas = false.
# ---------------------------------------------------------------------------
resource "oci_limits_quota" "free_tier" {
  count = var.enable_quotas ? 1 : 0

  compartment_id = var.tenancy_ocid
  name           = "${var.project_name}-free-tier"
  description    = "Impide crear recursos por encima del free tier"
  statements = concat([
    "set compute-core quota standard-a1-core-count to ${var.a1_max_ocpus} in tenancy",
    "set compute-memory quota standard-a1-memory-count to ${var.a1_max_memory_gbs} in tenancy",
    "set block-storage quota total-storage-gb to ${var.block_storage_max_gbs} in tenancy",
  ], var.extra_quota_statements)
}

# ---------------------------------------------------------------------------
# Alarmas sobre las metricas custom que publican las VMs (namespace don_antonio)
# ---------------------------------------------------------------------------
locals {
  alarms = {
    disk_usage = {
      query    = "disk_used_pct[1h].max() > ${var.disk_alarm_pct}"
      severity = "WARNING"
      body     = "Un disco supera el ${var.disk_alarm_pct}%. Ampliar el volumen o archivar archivos viejos a la PC."
    }
    storage_usage = {
      query    = "storage_used_pct[1h].max() > ${var.storage_alarm_pct}"
      severity = "WARNING"
      body     = "Object Storage supera el ${var.storage_alarm_pct}% del cupo gratuito. Drenar el bucket de transito a la PC."
    }
    backup_stale = {
      query    = "backup_age_hours[1h].max() > ${var.backup_max_age_hours}"
      severity = "CRITICAL"
      body     = "El ultimo backup de la base tiene mas de ${var.backup_max_age_hours} h. Revisar don-antonio-db-backup.service."
    }
    db_metrics_missing = {
      query    = "backup_age_hours[1h]{host = \"db\"}.absent(3h)"
      severity = "CRITICAL"
      body     = "La VM de base de datos dejo de reportar metricas (caida o agente roto)."
    }
  }
}

resource "oci_monitoring_alarm" "this" {
  for_each = local.alarms

  compartment_id        = var.compartment_id
  metric_compartment_id = var.compartment_id
  namespace             = var.metrics_namespace
  display_name          = "${var.project_name}-${each.key}"
  query                 = each.value.query
  severity              = each.value.severity
  body                  = each.value.body
  destinations          = [oci_ons_notification_topic.alerts.id]
  is_enabled            = true
  pending_duration      = "PT5M"
}
