#!/bin/sh
# Writes /runtime-config.js (window.__AGENT_RELAY_DASHBOARD_CONFIG__) from the
# DASHBOARD_* env. Run by the nginx image entrypoint before nginx starts.
set -eu

html_root="${DASHBOARD_HTML_ROOT:-/usr/share/nginx/html}"
target="${html_root}/runtime-config.js"

# Values are validated in this shell (not inside a command substitution, where
# an exit would not stop the script).
require_line() {
  case "$1" in
    *[[:cntrl:]]*)
      echo "40-runtime-config: $2 must be a single line without control characters" >&2
      exit 1
      ;;
  esac
}

# JSON string literal for an already-validated single-line value.
json_string() {
  escaped=$(printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's#</#<\\/#g')
  printf '"%s"' "$escaped"
}

require_path() {
  case "$1" in
    /*) ;;
    *) echo "40-runtime-config: $2 must start with / (got: $1)" >&2; exit 1 ;;
  esac
}

session_visualizations="${DASHBOARD_SESSION_VISUALIZATIONS_ENABLED:-false}"
analytics_enabled="${DASHBOARD_ANALYTICS_ENABLED:-false}"
case "$analytics_enabled" in
  true|false) ;;
  *) echo "40-runtime-config: DASHBOARD_ANALYTICS_ENABLED must be true or false" >&2; exit 1 ;;
esac
case "$session_visualizations" in
  true|false) ;;
  *) echo "40-runtime-config: DASHBOARD_SESSION_VISUALIZATIONS_ENABLED must be true or false" >&2; exit 1 ;;
esac
session_read_api="${DASHBOARD_SESSION_READ_API_ENABLED:-false}"
case "$session_read_api" in
  true|false) ;;
  *) echo "40-runtime-config: DASHBOARD_SESSION_READ_API_ENABLED must be true or false" >&2; exit 1 ;;
esac
# The Operator page's Work groups view. Off by default even when the read API
# serves /v1/session-intel/work-groups.
session_work_groups="${DASHBOARD_SESSION_WORK_GROUPS_ENABLED-false}"
case "$session_work_groups" in
  true|false) ;;
  *) echo "40-runtime-config: DASHBOARD_SESSION_WORK_GROUPS_ENABLED must be true or false" >&2; exit 1 ;;
esac
session_agent_names="${DASHBOARD_SESSION_AGENT_NAMES_ENABLED-false}"
case "$session_agent_names" in
  true|false) ;;
  *) echo "40-runtime-config: DASHBOARD_SESSION_AGENT_NAMES_ENABLED must be true or false" >&2; exit 1 ;;
esac
# The `@name` agent filter in session search. Set false while the session
# backend's agent index isn't ready; `@name` is then searched as plain text.
# The dashboard also turns it off by itself on an agent_filter_not_ready reply.
session_agent_filter="${DASHBOARD_SESSION_AGENT_FILTER_ENABLED-true}"
case "$session_agent_filter" in
  true|false) ;;
  *) echo "40-runtime-config: DASHBOARD_SESSION_AGENT_FILTER_ENABLED must be true or false" >&2; exit 1 ;;
esac
# A recorded short summary under each session title in the list, from the
# reader's includeShortSummary=recorded opt-in. Off by default.
session_short_summaries="${DASHBOARD_SESSION_SHORT_SUMMARIES_ENABLED-false}"
case "$session_short_summaries" in
  true|false) ;;
  *) echo "40-runtime-config: DASHBOARD_SESSION_SHORT_SUMMARIES_ENABLED must be true or false" >&2; exit 1 ;;
esac
# The Sessions page's Overlaps view. Off by default even when the read API
# serves /v1/coordination/overlaps (Khaliq, 2026-11-10).
coordination_overlaps="${DASHBOARD_COORDINATION_OVERLAPS_ENABLED-false}"
case "$coordination_overlaps" in
  true|false) ;;
  *) echo "40-runtime-config: DASHBOARD_COORDINATION_OVERLAPS_ENABLED must be true or false" >&2; exit 1 ;;
esac
# The Operator view (nav item and #/operator). Off by default on self-host
# until the self-hosted read path serves its reads; with it off, #/operator
# lands on Sessions. Hosted builds publish no runtime config and keep it.
operator_view="${DASHBOARD_OPERATOR_VIEW_ENABLED-false}"
case "$operator_view" in
  true|false) ;;
  *) echo "40-runtime-config: DASHBOARD_OPERATOR_VIEW_ENABLED must be true or false" >&2; exit 1 ;;
esac
# The "Needs your input" inbox (nav item and #/approvals). Off by default on
# self-host, where owner approvals are not active yet; with it off,
# #/approvals lands on Sessions. The approve deep link
# (/dashboard/approvals/<id>) is not gated. Hosted keeps it.
approvals_view="${DASHBOARD_APPROVALS_VIEW_ENABLED-false}"
case "$approvals_view" in
  true|false) ;;
  *) echo "40-runtime-config: DASHBOARD_APPROVALS_VIEW_ENABLED must be true or false" >&2; exit 1 ;;
esac
# Transcript search in the Sessions list: free text also reads
# relay-control's /v1/workspaces/:ws/sessions/search, merged with the
# metadata matches. On by default; a backend without it answers 501 and the
# list keeps its metadata matches. Set false to send no transcript search.
session_transcript_search="${DASHBOARD_SESSION_TRANSCRIPT_SEARCH_ENABLED-true}"
case "$session_transcript_search" in
  true|false) ;;
  *) echo "40-runtime-config: DASHBOARD_SESSION_TRANSCRIPT_SEARCH_ENABLED must be true or false" >&2; exit 1 ;;
esac
app_path="${DASHBOARD_APP_PATH:-/}"
api_base_path="${DASHBOARD_API_BASE_PATH:-/cloud/api}"
login_path="${DASHBOARD_LOGIN_PATH:-/login}"
public_url="${DASHBOARD_PUBLIC_URL:-}"
# Optional enterprise branding: one JSON object (see README "Customer profile").
# The SPA validates each field and ignores what it can't use.
customer_profile="${DASHBOARD_CUSTOMER_PROFILE:-}"
for pair in "DASHBOARD_APP_PATH=$app_path" "DASHBOARD_API_BASE_PATH=$api_base_path" \
  "DASHBOARD_LOGIN_PATH=$login_path" "DASHBOARD_PUBLIC_URL=$public_url"; do
  require_line "${pair#*=}" "${pair%%=*}"
done
require_path "$app_path" DASHBOARD_APP_PATH
require_path "$api_base_path" DASHBOARD_API_BASE_PATH
require_path "$login_path" DASHBOARD_LOGIN_PATH
# The SPA's API clients call /cloud/api on their own origin (the chart routes
# relaycontrol there); a different prefix would be written but never used.
if [ "$api_base_path" != "/cloud/api" ]; then
  echo "40-runtime-config: DASHBOARD_API_BASE_PATH must be /cloud/api (got: $api_base_path)" >&2
  exit 1
fi
require_line "$customer_profile" DASHBOARD_CUSTOMER_PROFILE
# Surrounding JSON whitespace is fine; the shape check looks past it.
profile_shape=$(printf '%s' "$customer_profile" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')
case "$profile_shape" in
  "" | "{"*"}") ;;
  *) echo "40-runtime-config: DASHBOARD_CUSTOMER_PROFILE must be empty or a JSON object" >&2; exit 1 ;;
esac
if [ "${#customer_profile}" -gt 65536 ]; then
  echo "40-runtime-config: DASHBOARD_CUSTOMER_PROFILE is larger than 64 KiB" >&2
  exit 1
fi
case "$public_url" in
  "" | http://* | https://*) ;;
  *) echo "40-runtime-config: DASHBOARD_PUBLIC_URL must be empty or an http(s) URL (got: $public_url)" >&2; exit 1 ;;
esac

tmp="${target}.tmp.$$"
{
  printf 'window.__AGENT_RELAY_DASHBOARD_CONFIG__ = Object.freeze({\n'
  printf '  analyticsEnabled: %s,\n' "$analytics_enabled"
  printf '  sessionVisualizations: %s,\n' "$session_visualizations"
  printf '  sessionReadApi: %s,\n' "$session_read_api"
  printf '  sessionWorkGroups: %s,\n' "$session_work_groups"
  printf '  sessionAgentNames: %s,\n' "$session_agent_names"
  printf '  sessionAgentFilter: %s,\n' "$session_agent_filter"
  printf '  sessionShortSummaries: %s,\n' "$session_short_summaries"
  printf '  coordinationOverlaps: %s,\n' "$coordination_overlaps"
  printf '  operatorView: %s,\n' "$operator_view"
  printf '  sessionTranscriptSearch: %s,\n' "$session_transcript_search"
  printf '  approvalsView: %s,\n' "$approvals_view"
  printf '  appPath: %s,\n' "$(json_string "$app_path" DASHBOARD_APP_PATH)"
  printf '  apiBasePath: %s,\n' "$(json_string "$api_base_path" DASHBOARD_API_BASE_PATH)"
  printf '  loginPath: %s,\n' "$(json_string "$login_path" DASHBOARD_LOGIN_PATH)"
  printf '  publicUrl: %s,\n' "$(json_string "$public_url" DASHBOARD_PUBLIC_URL)"
  # Embedded as a JSON string and parsed in the browser, so the profile is
  # data, never script; malformed JSON leaves the default branding.
  if [ -n "$customer_profile" ]; then
    printf '  customerProfile: (function (s) { try { return JSON.parse(s); } catch (e) { return null; } })(%s)\n' \
      "$(json_string "$customer_profile" DASHBOARD_CUSTOMER_PROFILE)"
  else
    printf '  customerProfile: null\n'
  fi
  printf '});\n'
} > "$tmp"
mv "$tmp" "$target"
echo "40-runtime-config: wrote $target" >&2
