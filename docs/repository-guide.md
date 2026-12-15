# Agent Relay Dashboard

A React/Vite page for Agent Relay sessions: the session list with filters,
full transcripts (prompts, replies, tool calls and results, diffs, subagents),
message search, and team activity. It uses the existing login and HttpOnly
session cookie and reads only the `/cloud/api` session routes, which scope every
read to the signed-in workspace. Session links are `?session=<id>&source=<source>`
on the app's base path; hosted `/dashboard/sessions/<id>?source=` links also open.
No separate authentication, preview mode, or production-data proxy.

## Product analytics

Analytics is off by default. Set `DASHBOARD_ANALYTICS_ENABLED=true` in a self-hosted
image's runtime environment to enable the typed browser adapter. Control must also
have its analytics destination configured. The browser sends only registered
`dashboard.page_viewed` and `dashboard.session_opened` events to the same-origin
`/cloud/api/v1/analytics/events` gateway using the existing HttpOnly session cookie.
Control authenticates the caller, derives workspace/organization attribution,
and selects its collector or PostHog adapter. The browser receives no producer
credential, PostHog key, or destination URL, and never falls back to a hosted sink.

Only fixed page categories and entry-source enums are exported. Session opens
are captured after a transcript read succeeds; a failed read emits nothing.
An explicit `from` list filter distinguishes search/list entry; other opens use
`link`. IDs, URLs, search text, titles, transcript content and exceptions are
excluded. Category page views are emitted when the authenticated shell changes
category. Account/workspace changes or shell teardown discard pending work.
The in-memory buffer is capped at 32 events, three attempts and a 20-second
delivery budget per event; requests time out after three seconds. Authentication,
authority or a disabled gateway stops delivery until the context changes.
A gateway `202` means the gateway accepted the request, not that the collector
has persisted it. Collector durability requires independent file readback.

## Designer development

For UI iteration without a backend, run `npm ci` and `npm run design`. The
separate development workbench renders the real App against synthetic responses,
with a data catalog and explicit proposed-field labels. It is excluded from the
production entry and adds no product sample-data mode or authentication path.
See [designer onboarding](designer-onboarding.md).

## Run

Install dependencies here with `npm ci`, then run `npm run dev` from the Cloud
checkout. Open the printed gateway URL, normally http://localhost:3100/dashboard/.
Cloud starts Vite and marketing proxies `/dashboard` to it. `/login` and
`/cloud/api` remain on the shared origin. Opening Vite directly does not provide
a login or backend.

The same arrangement applies in production at agentrelay.com/dashboard/.
`npm run build` produces static assets; `wrangler.jsonc` is the static host config.

Self-hosted images serve the SPA at `/` next to a chart-rendered
`/runtime-config.js` (`window.__AGENT_RELAY_DASHBOARD_CONFIG__` with `appPath`,
`apiBasePath`, `loginPath`). Build them with:
```sh
DASHBOARD_BASE_PATH=/ DASHBOARD_RUNTIME_CONFIG_URL=/runtime-config.js npm run build
```

`DASHBOARD_BASE_PATH` sets the asset base (default `/dashboard/`) and must match
the runtime `appPath`. The SPA reads `appPath` and `loginPath`; it always calls
the API at `/cloud/api` on its own origin, so route that prefix to relaycontrol
(`apiBasePath` in the config is informational). `DASHBOARD_RUNTIME_CONFIG_URL` adds the config script to
`index.html`; leave it unset for hosted builds. Routes are `#/flows…`,
`#/settings/<section>`, and query parameters for sessions, so no history
fallback is needed. The approve link relay-control hands out,
`/dashboard/approvals/<request_id>?workspace=<id>`, is an additional path
route (beside the session paths and the legacy `/downloads`): the self-host
nginx image serves the app shell for any unknown path, so it needs nothing
extra there; a static host without a fallback must serve `index.html` for it.

### Customer profile (enterprise branding)

Self-hosted images can carry a customer's brand without a rebuild. Set
`DASHBOARD_CUSTOMER_PROFILE` (the chart's `customerProfile` value) to one JSON
object. The image writes it into `/runtime-config.js` as `customerProfile`, and
the SPA validates each field and ignores the ones it can't use:

| field | effect |
| --- | --- |
| `productName` | Replaces "Agent Relay" in the sidebar, the device page and labels (when there is no logo, the name is shown in place of the wordmark). |
| `title` | Document title (defaults to `productName` when set, otherwise `Agent Relay · Dashboard`). |
| `logo` | `{ "light": url, "dark": url }`, or one URL for both themes. Replaces the mark and wordmark. |
| `favicon` | Favicon URL. |
| `accentColor` | Links, focus rings and active navigation (`#hex`, `rgb()`, `hsl()`, `oklch()`, `oklab()`). |
| `brandColor` | The solid primary button. |
| `supportUrl` | Adds Support to the account menu and the device page (`https`, `http`, `mailto:` or a same-origin path). |
| `poweredByAgentRelay` | `false` hides the "Powered by Agent Relay" line shown under a custom brand. |
| `desktop` | `{ "urlScheme": "agentrelay-acme", "siteUrl": "https://relay.acme.example" }`: the Agent Relay Desktop deep links (see below). Does not count as branding. |

Logo and favicon URLs may be `https`/`http`, same-origin paths or supported
`data:image` types (PNG, SVG, JPEG, WebP, GIF or icons, up to about 60 KB).
Colors must be `#hex`, `rgb()`, `hsl()`, `oklch()` or `oklab()` values the
browser accepts; any other value keeps the default, and the primary button's
text turns dark on a light `brandColor`. Without a profile
(and always in the hosted build, which has no runtime config) the dashboard
looks exactly as before.

The container refuses to start when `DASHBOARD_CUSTOMER_PROFILE` is not a
single-line JSON object or is larger than 64 KiB. A value that is shaped like
an object but is not valid JSON starts normally with the default branding.
Example:
```sh
DASHBOARD_CUSTOMER_PROFILE='{"productName":"Acme Relay","logo":{"light":"https://acme.example/logo-dark-text.svg","dark":"https://acme.example/logo-light-text.svg"},"favicon":"https://acme.example/favicon.svg","accentColor":"#7c3aed","brandColor":"#5b21b6","supportUrl":"mailto:support@acme.example","poweredByAgentRelay":true}'
```

#### Hosted logo (`/brand/`)

Files under `/usr/share/nginx/html/brand/` are served at `/brand/<file>` with
`Content-Security-Policy: default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox`,
`X-Content-Type-Options: nosniff` and a five-minute cache; a missing file is a
404, not the app shell. The infra chart mounts its `global.branding.logo`
ConfigMap there, so an install can host its customer logo next to the
dashboard (`customerProfile.logo: /brand/logo.svg`, and relay-control's
`SELFHOST_LOGIN_LOGO_URL` for the sign-in page) without another web server.

#### Agent Relay Desktop links

Settings › Workspace shows **Connect your agents** with an
`<urlScheme>://connect?site=<siteUrl>&account=<user>&workspace=<workspace>`
link that opens Agent Relay Desktop signed in to this deployment
(`src/shell/desktop-links.ts` also builds `<urlScheme>://message?to=<agent@machine>&site=<siteUrl>`).
A Desktop built for one deployment registers its own scheme and refuses a link
naming another site, so set both to what that build uses. `urlScheme` must be a
lowercase scheme (`^[a-z][a-z0-9+.-]{0,63}$`, not `http`, `https`, `file`,
`javascript` and the like) and defaults to `agentrelay`; `siteUrl` must be a
bare `https` origin (`http` only for localhost). It defaults to the dashboard's
own origin when that origin qualifies; a dashboard served over plain `http`
(other than localhost) shows no Desktop links unless `siteUrl` names a valid
`https` origin. Invalid fields fall back on their own. The hosted build shows no
Desktop links here.

`npm run check` runs lint, tests and the production build. Licensed under FSL-1.1-ALv2 (see LICENSE and NOTICE).

### Remote coding agents

Settings → Connections includes Amp, Capy, Replicas, Devin and Cursor Cloud,
using Control's shared-cookie `/cloud/api` routes. No Cloud server actions,
Cloud database or browser credential storage are used. Deploy the corresponding
Control connection API and database migration before enabling these controls.
An older server's 404 is shown as unavailable, never as a successful connection.

Amp uses the existing enabled/configured Control module for discovery, explicit
thread binding, delivery inspection and disconnect. Amp's background history
issuer is still missing in Control, so the card reports history unavailable.
The other four cards validate and manage encrypted workspace credentials;
their Relay launch/binding and history workers still need to be ported. A saved
API key is not displayed as proof of those capabilities. Full parity and live
acceptance are prerequisites for retiring Cloud; see Control's
`docs/remote-agent-parity.md`.

### Incomplete session results

Session lists and their text/agent filters retain the backend's optional
`incomplete: {reason: "session_partial" | "session_partial_unbounded"}` coverage
indicator. Control and direct-reader paths accept only those reasons and redact
excluded session IDs/counts; malformed or conflicting body/header indicators fail
rather than appear complete. A malformed direct indicator cannot trigger a fallback
that hides it. Responses without an indicator keep their existing shape.

The list shows a partial-results notice, counts loaded sessions, and offers **Retry
results** without changing the query. An empty partial page says that other sessions
may be missing. Any partial list or facet page keeps the result set partial across
cursor pages until a fresh retry. Retained filter options keep their coverage
when the last project/harness pick is cleared; a fresh query/retry replaces both.
The opt-in work graph follows the same coverage
rule, and source-less session discovery cannot claim exhaustive absence from a
partial list. These indicators do not fix project-filter backend support or prove
that all history is searchable.

### Session visualizations

`DASHBOARD_SESSION_READ_API_ENABLED=true` (default false) reads list, search, activity, turns and events directly from the session read API, using the access token Control hands the page at `POST /cloud/api/v1/workspaces/:id/session-read/session`. The refresh token stays server side. A first page that the read API can't serve falls back to the existing `/cloud/api` path; timing, output and catalog always use it. The read API must allow the dashboard origin in CORS and expose `X-Relayhistory-Workspace-Id`. In this mode people's names come from Control's `GET /cloud/api/v1/workspaces/:id/sessions/members`; that needs relay-control 0.5.8 or later, and an older version shows no names.

Recorded agent names can appear beneath a session title alongside its harness and model. Enable `DASHBOARD_SESSION_AGENT_NAMES_ENABLED=true` only after both Control and the session reader support the `includeAgentName=recorded` list opt-in. It is off by default, keeping legacy list requests unchanged. The container accepts only literal `true` or `false` (unset defaults to false); static hosts can supply the strict boolean `sessionAgentNames` in the existing runtime config. A missing or malformed runtime value stays off. This requests optional top-level recorded metadata on both Control and direct-reader lists; it adds no catalog fetches and does not infer a name from historical actors or session titles. Missing names are omitted. Deploy compatible Control and reader versions before enabling this flag; it does not enable backend support by itself.

Session search reads `@name` as an agent filter. Set `DASHBOARD_SESSION_AGENT_FILTER_ENABLED=false` (static hosts: the strict boolean `sessionAgentFilter: false`) while the session backend's agent index isn't ready; `@name` is then searched as plain text and the agent suggestions are hidden. It is on by default (unset defaults to true), and the same strict `true`/`false` rules apply. With it on, a list request refused with `agent_filter_not_ready` also turns the filter off for that workspace until the person retries it or reloads, and the search runs as plain text with a short note.

A recorded short summary can appear under each session title in the list. Enable `DASHBOARD_SESSION_SHORT_SUMMARIES_ENABLED=true` (static hosts: the strict boolean `sessionShortSummaries`) only when the dashboard reads the session reader directly (`DASHBOARD_SESSION_READ_API_ENABLED=true`) and that reader serves the `includeShortSummary=recorded` list opt-in (`READ_API_LIST_SHORT_SUMMARY_ENABLED=true`). Control's list does not take the opt-in, so it is never sent there. Off by default; the same strict `true`/`false` rules apply.

The Operator view (its nav item and `#/operator`) is off by default on self-hosted installs: its Tasks list filters the session list by date, which the self-hosted session read API refuses today. Enable it with `DASHBOARD_OPERATOR_VIEW_ENABLED=true`; the container accepts only literal `true` or `false` (unset defaults to false). Wherever a runtime config is published, only the strict boolean `operatorView: true` shows it, and a missing or malformed value hides it. Hosted builds publish no runtime config and keep it on. When it is off, `#/operator` lands on the Sessions list and the view requests nothing.

The "Needs your input" inbox (its nav item and `#/approvals`) is off by default on self-hosted installs, where owner approvals are not active yet. Enable it with `DASHBOARD_APPROVALS_VIEW_ENABLED=true` (literal `true` or `false`, unset defaults to false; runtime config `approvalsView`, the same fail-closed rules as `operatorView`). When it is off, `#/approvals` lands on the Sessions list. The approve link relay-control hands out (`/dashboard/approvals/<request_id>`) still opens its request page.

Free text in the Sessions search matches recorded session metadata (relay-control's list `q`: title, task title, project, repo, short summary). Wherever a runtime config is published (self-host), the first page also searches transcript text through relay-control's `GET /cloud/api/v1/workspaces/:ws/sessions/search?q=&limit=50` (with the list's `source`, `project`, `since` and `until`); sessions with transcript matches are listed first, ranked by their number of matching events and then their newest match, with a matched excerpt under the title, followed by the metadata-only matches. Picking a column sorts as usual. A 501 or any other failure keeps the metadata matches without an error; an `@agent` search sends no transcript search. `DASHBOARD_SESSION_TRANSCRIPT_SEARCH_ENABLED=false` (runtime `sessionTranscriptSearch: false`) turns it off; it defaults to true. Hosted builds publish no runtime config and send no transcript search.

The Sessions page's Overlaps view (findings where agent sessions duplicated or collided with each other's work) is off by default. Enable `DASHBOARD_COORDINATION_OVERLAPS_ENABLED=true` to show it; the container accepts only literal `true` or `false` (unset defaults to false), and static hosts can supply the strict boolean `coordinationOverlaps` in the runtime config. It also needs `DASHBOARD_SESSION_READ_API_ENABLED=true` and a read API that serves `GET /v1/coordination/overlaps` (`READ_API_COORDINATION_OVERLAPS_ENABLED=true`). When it is off the page requests nothing from that endpoint, even if the read API serves it.

The Timeline, Decision tree and Work graph views are ported from Cloud. They are off by default. Set `DASHBOARD_SESSION_VISUALIZATIONS_ENABLED=true` in the container to emit the strict boolean `sessionVisualizations` in the existing runtime config. Static-host configurations can supply that boolean directly. Missing, false or malformed values retain Conversation and never mount graph reads.

The Operator page's Work groups view (recorded groups of sessions with their members, evidenced links and related pull requests) is off by default. Enable `DASHBOARD_SESSION_WORK_GROUPS_ENABLED=true` to show its tab; the container accepts only literal `true` or `false` (unset defaults to false), and static hosts can supply the strict boolean `sessionWorkGroups` in the runtime config. It also needs `DASHBOARD_SESSION_READ_API_ENABLED=true` and a read API that serves `GET /v1/session-intel/work-groups` (contract `session-intel-work-groups/1`). When it is off the page requests nothing from that endpoint, and the endpoint is read only when the tab is opened. Pages are continued only with the cursor the read API returned; a page from another snapshot, a repeated group or a refused cursor clears the list instead of restarting it. A `501` shows nothing: for `work_group_viewer_scope_unavailable` the view says it can't be shown for the viewer's access, clears any groups already loaded, and reads no other route or wider scope instead. Members form a tree of any depth: one is nested under another only where a spawn or fork edge between two members carries an event of that kind (spawn before fork when both are recorded). Every other recorded link (peer, delegation, reports-to, unclassified, a second parent, a link that would close a cycle, or one whose other session isn't shown) is listed on the members it joins, and a session outside the group is never named. Each member shows its harness icon from its recorded `session.source`, the same harness key the session list uses; a source without an icon shows the generic glyph and the recorded name. The events behind a group, member, link or pull request are not shown or linked, and reloading the view reads only this endpoint, never the session list or daily activity.

Work graph requires the relaycontrol catalog identity contract (`sessionId`, `source`, `workspaceId`, `found`). Every request uses the existing `/cloud/api` cookie and workspace routes; the dashboard does not contact History directly. Explicit workspace links must match the signed-in workspace. Links to another workspace show a mismatch message without issuing session reads; relaycontrol has no workspace-switch endpoint.

Discovery uses exact recorded catalog/replay identities, at most 80 additional related sessions, four concurrent sessions and ten event/turn pages per session. It does not infer causality from a shared PR or nearby timestamps. Failed/partial evidence is visible and can be retried. Hosted Cloud SQL-only PR attribution is not invented when the server does not supply it.

Session details also read a recorded model summary through relaycontrol's
workspace-scoped `/sessions/:sessionId/summary` route, matching Cloud #6011.
The summary loads independently of the transcript and overview. Missing History
support renders no summary block; an empty stored result says “No summary yet”.
A failed read cannot delay the transcript or invent a summary. This requires
the companion relaycontrol summary route; existing login and cookies are reused.

The session view observes a validated empty summary with read-only GETs about
two seconds after each completed read, for at most 30 total requests and 60
seconds from admission of that account/workspace/session/source/manual-attempt
scope. Ready, unsupported, any failed read (including quota or authorization
errors), and a 15-second request timeout stop observation. There is only one
request in flight per observer; scope changes and the deadline abort it, and
late results are discarded. Hidden pages abort/pause without renewing either
budget; returning can check only inside the original window. The validated
Dashboard account scopes these reads; shell display context is not authority.
This does not add detection of cookie changes outside the current app context.

An empty read does not disclose the worker's terminal, quota, or retry state,
so the UI cannot distinguish those hidden states from generation still in
progress. Observation never triggers generation and is not proof of a summary
becoming visible within 60 seconds of native session creation. The view window
begins later, and a hidden page or collapsed Details panel may not show it.

## Factory sessions

Settings → Connections accepts your Factory API key when Control advertises
Factory as implemented and enabled. Control's provider probes and Factory
routes must be deployed first; `SELFHOST_FACTORY_ENABLED` is off by default.
The key goes only to Control’s same-origin cookie-authenticated API, is stored
encrypted there, and is cleared from the form on submission. Only its masked
ending is displayed afterward. The person who connected Factory manages its
key and session bindings.

Choose a listed computer and an existing session to connect it as a Relay
agent. Keep the Factory Mac app open with Remote Control connected under
Settings → Droid Computers. The dashboard creates no computers or Factory
chats, does not enable Remote Control, and does not delete chats when a binding
is disconnected. Factory transcript history remains unavailable through this
connection. Capy, Replicas and the other remote-provider key cards use the
separate Control remote-agent-connections API described above.

## Session upload policy (Settings › Policies)

Organization owners and admins get **Settings › Policies**
(`#/settings/policies`); members don't see it. It reads and writes Control's
`GET|PUT|DELETE /cloud/api/v1/organizations/{org}/capture-policy` with the
session cookie, and Agent Relay Desktop applies the result:

| Setting | Key | Values |
| --- | --- | --- |
| What gets uploaded | `sharing_mode` | `selected`, `new`, `all` |
| Who controls uploading | `upload_control` | `operator`, `user` |
| "Oops" window before upload | `oops_window_seconds` | `0` to `86400` (Control serves `900` while `upload_control` is `operator` and none is stored) |
| People may delete uploaded sessions | `user_retroactive_delete` | `true`, `false` |

Each setting can also be left as "Let each person choose" (the key is left
out); a key that is set is locked in Desktop. **Save policy** replaces the
whole `settings` object with `If-Match: <revision>`. If someone else saved in
between (`409 revision_mismatch`), nothing is written and the page reloads the
latest policy. Control's `400 invalid_policy` message is shown as is. **Reset
all to let people choose** sends `DELETE` (settings `{}`) after a confirmation.
When Control's `SELFHOST_OPERATOR_CONTROLS` is `off`, writes answer
`403 operator_controls_not_entitled` and the page turns read only with that
reason. Control has no read that reports the switch, so the page learns it from
the first refused write.

The same page carries a **Workspace leaders** card for the current workspace:
one agent-name pattern per line (`GET|PUT /cloud/api/v1/workspaces/{id}/leaders`,
body `{ "patterns": [...] }`), checked before sending (at most 64 patterns of
1 to 128 characters, whole-name and case-sensitive, `*` and `?` the only
wildcards, duplicates collapsed), with the agents currently matched listed
below. Control's `400 invalid_request` and `502 workspace_leaders_unavailable`
messages are shown as is; hosts pick up a change within about a minute.

## Password sign-in (self-hosted)

When relaycontrol lists `password` in `SELFHOST_SIGNIN_METHODS`, signed-out
visitors land on `#/sign-in`, with `#/register` and `#/forgot-password` beside
it. The page reads the public `/cloud/api/v1/auth/login-config` and shows only
the configured methods. Any install without passwords, and any custom
`DASHBOARD_LOGIN_PATH`, goes to relaycontrol's `/login` as before. The emailed
`/login/password/verify` and `/login/password/reset` links stay on
relaycontrol's own pages, so their tokens never reach this app.

## Relay Chief

### Feature availability

The dashboard reads the installation's capabilities from the signed-in,
same-origin `GET /cloud/api/v1/capabilities` endpoint, which reports selected
features and deployment capabilities. Flows and Chief are hidden from navigation and
their route components do not mount until the server returns the corresponding
boolean as true. Workflow token creation is also hidden when Flows is off;
existing tokens remain available for inspection and revocation. Environment,
account connections and general token controls remain available.

On the first read, missing endpoints, invalid responses, signed-out requests,
pending reads and an eight-second timeout keep both features off. Returning to
the app checks again behind the current state, so an open page keeps unsaved
work; only the server saying the feature is off, or that the session ended,
closes it. There is no runtime-config, URL or local-storage override. Control
remains responsible for authenticated API enforcement.

A Control version without this endpoint keeps these features unavailable.

The session **Delete session** control requires both an owner/admin role and
`session_delete: true`. Control derives that capability from its erase URL/secret
configuration and operator-controls gate; it is not a `SELFHOST_FEATURES` switch.
Initial discovery must return a valid true value before the control mounts.
An absent key (including older Control) means false; a later false closes an open
confirmation. Tab-return refreshes retain the shared capability provider's behavior
described above: a network failure preserves the previous valid server answer.
This is availability discovery only: Control still authorizes every DELETE, and
the pipeline can refuse a particular session or report a runtime outage.

The separate **Remove my Cloud copy** action uses Control's
`DELETE /cloud/api/v1/workspaces/:workspaceId/sessions/:sessionId?source=…`
with `X-Confirm-Removal: remove-cloud-copy` and
`X-Confirm-Removal-User-Id` containing the member ID read immediately before
the confirmation opened. Control compares that ID with the authenticated
member on DELETE and rejects a stale confirmation before reaching History.
The action requires a literal `session_upload_remove_own: true` from the
signed-in capabilities response;
older Control versions and unavailable capability reads keep it hidden. Control
returns `{updated:true}` only after History acknowledges the member-owned copy
removal and upload fence. The dashboard treats any other answer as a failure.
Unlike other features, this privacy action also closes during a tab-return
capability check and stays closed if that check fails; a fresh true answer
reopens it.
Before each confirmed removal or manual retry, the dashboard re-reads the
signed-in account and workspace. A different member or workspace closes the
confirmation and requires a page reload, so a previous member's confirmation
cannot be reused after a sign-in change. Control's `409 confirmation_stale`
also closes the confirmation if the member changes between that read and the
DELETE.
The confirmation says that local history and teammates' uploads remain. This
action is distinct from **Delete session**, which permanently erases a session
for everyone. A 503 `Retry-After` of up to five minutes delays the next manual
attempt; the dashboard never retries removal automatically.

Control keeps this capability off by default while History's own-removal
endpoint is provisional under the records-only freeze. Do not enable its
`SELFHOST_OWN_UPLOAD_REMOVAL_ENABLED` setting until the History owner qualifies
the endpoint, member isolation, repeat requests and upload fencing end to end.

### Owner approvals and the decision inbox

`/dashboard/approvals/<request_id>?workspace=<id>` is the page a delegate's
`request_owner_approval` links its owner to (Cloud's
`app/dashboard/approvals/[requestId]`). It reads and decides the request with
relay-control's `GET|POST /cloud/api/v1/workspaces/:id/delegates/approval-requests/:requestId`
(`{decision: "approve" | "deny"}`) under the signed-in session. Control answers
only the request's owner (anyone else gets 404) and mints the tier O approval
itself on approve; the page never mints anything. Without `?workspace=` it uses
the signed-in workspace. A signed-out visitor goes through sign-in and returns
to the same link.

`#/approvals` (**Needs your input**) lists the signed-in person's pending
questions and approval requests in the current workspace from
`GET /cloud/api/v1/workspaces/:id/delegates/inbox`, in Control's severity
order. Questions are answered in place with
`POST .../delegates/inbox/questions/:questionId {answer}`; approval requests
open their decision page. Item kinds the page does not know are skipped.

relay-control offers `request_owner_approval` and `ask_owner_question` only
when `SELFHOST_APPROVALS_PAGE=true`; turn that on once a dashboard with this
page is deployed.

`#/chief` provides project setup (project, operating policy, review) and the chief
detail view: readiness, assignments, verification, reservations and decisions.
It calls relaycontrol's workspace-scoped `/cloud/api/v1/workspaces/:id/chiefs`
routes with the existing cookie session. The server supplies environment and
readiness status; there are no browser-side fixtures or credential stores.

For standalone local development, `DASHBOARD_API_ORIGIN` may point to a local
relaycontrol origin. Vite forwards only `/cloud/api` and `/login`. When using a
preview, set `DASHBOARD_PREVIEW_HOST` to its exact host. Without the variable,
the existing Cloud gateway development path is unchanged.
