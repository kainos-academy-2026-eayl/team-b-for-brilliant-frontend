#!/usr/bin/env bash
# Usage: security-summary.sh <sarif-dir> <output.md>
# Builds a Markdown table of finding counts from every *.sarif file in <sarif-dir>.
set -euo pipefail

sarif_dir="$1"
output="$2"

{
  echo "<!-- security-summary-frontend -->"
  echo "## Frontend security scan summary"
  echo
  echo "| Scan | Findings | Critical | High |"
  echo "| --- | --- | --- | --- |"
} > "$output"

shopt -s nullglob
files=("$sarif_dir"/*.sarif)

for file in "${files[@]}"; do
  name="$(basename "$file" .sarif)"
  # Trivy rules carry a CVSS-based security-severity (>= 9 critical, 7-8.9 high).
  jq -r --arg name "$name" '
    ([.runs[].tool.driver.rules[]? | {key: .id, value: ((.properties["security-severity"] // "0") | tonumber)}] | from_entries) as $sev
    | [.runs[].results[]?] as $res
    | ([$sev[]] | any(. > 0)) as $hasSeverity
    | "| \($name) | \($res | length) | "
      + (if $hasSeverity then "\([$res[] | select(($sev[.ruleId] // 0) >= 9)] | length)" else "–" end) + " | "
      + (if $hasSeverity then "\([$res[] | select(($sev[.ruleId] // 0) >= 7 and ($sev[.ruleId] // 0) < 9)] | length)" else "–" end) + " |"
  ' "$file" >> "$output"
done

if [[ ${#files[@]} -eq 0 ]]; then
  echo "| _No scan reports were produced_ | | | |" >> "$output"
fi

{
  echo
  if [[ -n "${SECURITY_TAB_URL:-}" ]]; then
    echo "Full details and tracking: [Security tab]($SECURITY_TAB_URL)."
  fi
  echo "Trivy lists fixable HIGH/CRITICAL vulnerabilities."
  echo "A missing row means that scan was skipped or did not finish."
} >> "$output"
