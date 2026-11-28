#!/usr/bin/env bash
# Upload files to the R2 bucket and print public links (also to the GitHub job summary).
# Usage: scripts/publish-to-r2.sh <prefix> <file> [file...]
# Needs: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY. Optional: R2_BUCKET, R2_PUBLIC_BASE.
set -euo pipefail
prefix="$1"; shift
bucket="${R2_BUCKET:-ai-reels-media}"
base="${R2_PUBLIC_BASE:-https://media.reva-works.com}"
if [ -z "${R2_ACCESS_KEY_ID:-}" ] || [ -z "${R2_SECRET_ACCESS_KEY:-}" ] || [ -z "${R2_ACCOUNT_ID:-}" ]; then
  echo "R2 secrets not set; skipping upload (files are still in the run's Artifacts)." | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
  exit 0
fi
export AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" AWS_DEFAULT_REGION=auto
# R2 does not support the newer default CRC checksums of AWS CLI v2.23+
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
endpoint="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"
stamp="$(date -u +%Y%m%d-%H%M%S)"
[ -n "${R2_NO_STAMP:-}" ] && stamp=""
{ echo "## 🔗 Results"; echo; } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
for f in "$@"; do
  [ -f "$f" ] || continue
  key="${prefix}${stamp:+/$stamp}/$(basename "$f")"
  aws s3 cp "$f" "s3://${bucket}/${key}" --endpoint-url "$endpoint" --only-show-errors
  url="${base}/${key}"
  echo "$url"
  echo "- [$(basename "$f")]($url)" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
done
