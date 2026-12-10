#!/usr/bin/env bash
# Turns a Trivy JSON baseline report into a Trivy ignore file, so the gate scan
# only fails on findings that are not already present in the baseline.
#
# Usage: trivy-baseline-ignore.sh <baseline-report.json> <ignore-file.yaml> <label>
set -euo pipefail

report="${1:?baseline report required}"
ignore_file="${2:?ignore file required}"
label="${3:?label required}"

# An empty result list means nothing was scanned, which would make every finding look new.
if [[ "$(jq '(.Results // []) | length' "$report")" -eq 0 ]]; then
  echo "::error title=Trivy ($label)::The baseline scan found nothing to scan, so it can't be used for comparison."
  exit 1
fi

# Ignore by CVE id + package URL so a different package hit by the same CVE still fails.
jq '
  [(.Results // [])[] | (.Vulnerabilities // [])[]
    | {id: .VulnerabilityID, purl: (.PkgIdentifier.PURL // null)}]
  | group_by(.id)
  | map(. as $g
      | {id: $g[0].id}
      + (if any($g[]; .purl == null) then {}
         else {purls: ($g | map(.purl) | unique)} end))
  | {vulnerabilities: .}
' "$report" > "$ignore_file"

count=$(jq '.vulnerabilities | length' "$ignore_file")
echo "Baseline for $label has $count known vulnerabilities; they will be ignored."
