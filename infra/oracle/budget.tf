# Optional safety net: a $1/month budget on the whole tenancy that emails you
# as soon as any real charge appears. Budgets themselves are free.
resource "oci_budget_budget" "guard" {
  count = var.budget_alert_email != "" ? 1 : 0

  compartment_id = var.tenancy_ocid
  display_name   = "${var.project_name}-free-tier-guard"
  description    = "Alerts if anything outside Always Free starts costing money."
  amount         = 1
  reset_period   = "MONTHLY"
  target_type    = "COMPARTMENT"
  targets        = [var.tenancy_ocid]
}

resource "oci_budget_alert_rule" "any_spend" {
  count = var.budget_alert_email != "" ? 1 : 0

  budget_id      = oci_budget_budget.guard[0].id
  display_name   = "any-actual-spend"
  type           = "ACTUAL"
  threshold      = 1
  threshold_type = "PERCENTAGE"
  recipients     = var.budget_alert_email
  message        = "Oracle Cloud has started charging your account. Check Billing > Cost Analysis."
}
