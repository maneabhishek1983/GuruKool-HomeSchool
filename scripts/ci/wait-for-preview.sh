#!/usr/bin/env bash
# Waits for a Vercel preview to answer, and reports whether CI can test it.
#
# Inputs (environment):
#   PREVIEW_URL                      preview deployment URL (required)
#   VERCEL_AUTOMATION_BYPASS_SECRET  Protection Bypass for Automation token (optional)
#   WAIT_SECONDS                     how long to keep trying (default 120)
#
# Outputs (written to $GITHUB_OUTPUT when set):
#   reachable=true|false
#   blocked_by=<reason>              only when reachable=false
#
# Exit status: 0 when the preview answered or is blocked for lack of a bypass
# token (nothing to test, reported as a warning); 1 when it never came up or a
# configured token was rejected.
set -uo pipefail

url="${PREVIEW_URL:?PREVIEW_URL is required}"
token="${VERCEL_AUTOMATION_BYPASS_SECRET:-}"
wait_seconds="${WAIT_SECONDS:-120}"
headers_file="$(mktemp)"
trap 'rm -f "$headers_file"' EXIT

emit() {
  if [ -n "${GITHUB_OUTPUT:-}" ]; then echo "$1" >> "$GITHUB_OUTPUT"; fi
}

summary() {
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "$1" >> "$GITHUB_STEP_SUMMARY"; fi
}

probe() {
  if [ -n "$token" ]; then
    curl -s -o /dev/null -D "$headers_file" -w '%{http_code}' --max-time 15 \
      -H "x-vercel-protection-bypass: ${token}" "$url"
  else
    curl -s -o /dev/null -D "$headers_file" -w '%{http_code}' --max-time 15 "$url"
  fi
}

# Why Vercel refused the request, or nothing if it did not refuse.
blocked_reason() {
  local code="$1"
  if grep -qi '^x-vercel-mitigated:' "$headers_file"; then
    echo 'Vercel firewall challenge'
  elif [ "$code" = '401' ] || grep -qi '_vercel_sso_nonce' "$headers_file"; then
    echo 'Vercel Deployment Protection'
  fi
}

deadline=$((SECONDS + wait_seconds))
code='000'
reason=''
while [ "$SECONDS" -lt "$deadline" ]; do
  code="$(probe || true)"
  code="${code:-000}"
  reason="$(blocked_reason "$code")"

  if [ -n "$reason" ]; then
    break
  fi
  case "$code" in
    2??|3??)
      echo "Preview answered with HTTP ${code}."
      emit 'reachable=true'
      exit 0
      ;;
  esac
  echo "Preview not ready yet (HTTP ${code}); retrying."
  sleep 5
done

if [ -z "$reason" ]; then
  echo "::error title=Preview unreachable::${url} did not answer within ${wait_seconds}s (last HTTP ${code})."
  emit 'reachable=false'
  emit 'blocked_by=timeout'
  exit 1
fi

emit 'reachable=false'
emit "blocked_by=${reason}"

if [ -n "$token" ]; then
  echo "::error title=Preview blocked::${reason} refused the request (HTTP ${code}) even with VERCEL_BYPASS_TOKEN. Check that the token is current."
  exit 1
fi

if [ "$reason" = 'Vercel Deployment Protection' ]; then
  fix='Create a token under Vercel → Project Settings → Deployment Protection → Protection Bypass for Automation, then save it as the `VERCEL_BYPASS_TOKEN` repository secret.'
else
  fix='The firewall is challenging this runner as a bot. A `VERCEL_BYPASS_TOKEN` secret covers Deployment Protection but may not clear a firewall challenge; check Vercel → Project → Firewall for the rule or bot setting that fired.'
fi

echo "::warning title=E2E not run::${reason} blocks CI from reaching the preview (HTTP ${code}) and no VERCEL_BYPASS_TOKEN secret is configured. No tests were run."
summary '### E2E against preview: not run'
summary ''
summary "${reason} blocks CI from reaching \`${url}\` (HTTP ${code}), and the \`VERCEL_BYPASS_TOKEN\` repository secret is not set, so no tests ran."
summary ''
summary "$fix"
exit 0
