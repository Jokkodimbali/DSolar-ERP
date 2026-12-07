#!/usr/bin/env bash
# Imports the checks this wizard already created into Terraform state.
# Run this once, before your first `terraform apply` — see README.md.
set -euo pipefail
cd "$(dirname "$0")"

: "${GRAFANA_AUTH:?GRAFANA_AUTH is not set — see README.md}"
: "${GRAFANA_SM_ACCESS_TOKEN:?GRAFANA_SM_ACCESS_TOKEN is not set — see README.md}"

terraform import grafana_synthetic_monitoring_check.uptime_https___dsolar_erp_vercel_app 125
terraform import grafana_synthetic_monitoring_check.broken-links_https___dsolar_erp_vercel_app 126
