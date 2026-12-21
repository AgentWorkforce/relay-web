# Agent Relay Desktop – Implementation spec, Part A: tokens, shell, Sessions, Session view, Settings

Audience: the engineering agent rebuilding the desktop prototype as a native app (SwiftUI on macOS as the reference, then a GTK/Rust port with the same features, layout and wording).

Sources of truth, in this order:
1. Prototype source (read-only): `relay-web-design/tools/design/desktop/` (`App.tsx`, `SessionsPage.tsx`, `SessionView.tsx`, `SettingsPage.tsx`, `RunningNow.tsx`, `NewSessionDialog.tsx`, `SessionRequest.tsx`, `parts.tsx`, `model.ts`, `desktop.css`) plus the shared stylesheets it imports (`tools/design/operator/theme/agent-relay-theme.css`, `.../scale.css`, `tools/design/operator2/v2.css`, `.../access.css`, affectUI shell `src/affectui/screens/app-shell*/component.tsx`, dropdown `src/affectui/registry/dropdown-menu/component.clean.tsx`).
2. Live build (Current mode, sample data): `https://agentrelay-desktop-prototype.vercel.app/desktop/?demo=0`. All px values below marked "computed" were measured there at a 1440×930 viewport (window 1360×860).
3. Where the deployed build and the source differ, **the source wins** (the deploy lags a little, e.g. the "Reset / Save view" slide-in).

Conventions:
- `ink`, `muted`, `faint`, `blue` = the four text/accent colours defined in §1.1. "ink 5%" means `ink` at 5% alpha over the surface below (CSS `color-mix(in srgb, ink 5%, transparent)`).
- File references: `file:line` relative to `relay-web-design/tools/design/desktop/` unless a path is given.
- Wording is verbatim. Use the exact characters: en dash `–` (not hyphen) in sentences, `…` (one character), typographic quotes `“ ”`, `’` is **not** used – the prototype uses straight `'` in "isn't", "Don't".
- "Current" scope only. Demo-only extras (weekly cost "Your week: $402 est.", cost flags, rooms) are **out of scope** – the prototype hides them unless `?demo=1`.
- **PROPOSED** marks anything the prototype does not show and this spec invents.

---

## 1. Design tokens

### 1.1 Colours

Theme switch: `html[data-theme="dark" | "light"]`; preference stored as `dark` (default) / `light` / `system` (`src/shell/theme.ts`). While switching, a `theme-transitioning` class animates colours for 300 ms. Native: follow `NSApp.appearance`; "Match Mac" = system.

Core palette (`agent-relay-theme.css`; dark values computed, light values computed in light mode):

| Token | Role | Dark | Light |
|---|---|---|---|
| `--ar-ink` | Primary text, icons on hover, selected text | `#edf4fb` | `#20282e` |
| `--ar-muted` | Secondary text, body copy in rows, inactive nav text | `#a8b8c8` | `#606b73` |
| `--ar-faint` | Tertiary text, column headers, labels, placeholders, inactive icons | `#738394` | `#8d9ca7` |
| `--ar-blue` | Accent: focus ring, unread dot, filter count badge, send buttons, links | `#74b8e2` | `#4a90c2` |
| `--ar-blue-strong` | Switch "on" track | `#2f7bb0`* | `#2f7bb0` |
| Window material (sidebar + title bar, translucent over wallpaper) | `.ui-as-app` | `rgb(10 21 32 / .80)` + `blur(40px) saturate(180%)` | `rgb(246 249 252 / .88)` + `blur(40px) brightness(1.4) saturate(160%)` |
| Main content surface | `.ui-as-main` | `#0f1b29` | `#ffffff` |
| Popover / menu / dialog surface (`--aui-overlay`, "float") | | `#182a3e` | `#ffffff` |
| Sheet / deep surface | | `#0b1825` | `#f6f9fc` |
| Hairline between sidebar and main, under title bar (`--line`) | | `rgba(116,184,226,.16)` | `rgba(74,144,194,.16)` |
| Strong hairline (`--aui-border-strong`, kbd rings) | | `rgba(116,184,226,.28)` | `rgba(74,144,194,.30)` |
| Sidebar row hover (`--hover`) | | `rgba(116,184,226,.06)` | `rgba(74,144,194,.07)` |
| Sidebar row selected (`--select`) | | `rgba(116,184,226,.10)` | `rgba(74,144,194,.11)` |
| `--v2-fill` (field / secondary button fill) | | ink 3.5% | ink 3.5% |
| `--v2-hover` (row hover) | | ink 5% | ink 5% |
| `--v2-line` (table / card dividers) | | ink 8% | ink 8% |
| Success / live green | Active status dot, "Uploaded" icon, running progress | `#63d18b` | `#1d9f73` |
| Amber (waiting / attention) | Waiting rows, "Uploads in 12 min" | `#e8a200` (text on upload label `#b27a00`) | `#e8a200` / `#b27a00` |
| Danger (destructive buttons, danger menu items) | `.dk-tool--danger`, Confirm danger | `#d95b63` (theme `--status-danger` dark is `#f0727f`) | `#d95b63` |
| Settings state "Connected" dot | | `#2fa36b` | `#2fa36b` |
| Settings state "Needs attention" | dot / text | `#e0a030` / `#b7791f` | same |
| Bulk bar background | | `#263240` | `#1a222b` (dark bar in both themes) |
| Toast | | bg = ink, text = main surface | same rule |
| Dialog scrim | | `rgba(32,40,46,.45)` | `rgba(29,79,122,.12)` |

\* `--ar-blue-strong` in dark computes to the same `#2f7bb0` on the switch.

Light theme sidebar text is darker than the generic muted/faint so it reads on the bright material (`desktop.css:1797-1815`): sidebar item text `#3a444b`, group label `#5f6b74`, current item text and icon `#161d22`.

Traffic lights (`desktop.css:99-120`): 12 px circles, gap 8, at top 14 / left 16; red `#ff5f57`, yellow `#febc2e`, green `#28c840`, each with `inset 0 0 0 .5px rgba(0,0,0,.15)`. Native: use the real window buttons; keep them at this position (macOS default for a full-size content view with `titlebarAppearsTransparent`).

### 1.2 Typography (`operator/theme/scale.css`, `desktop.css:31-37`)

- Family: Inter (variable). Native macOS: SF Pro is acceptable **only** if Inter cannot be bundled; prefer bundling Inter for 1:1 metrics. Monospace: `ui-monospace, "SF Mono", Menlo`.
- Letter-spacing: −0.15 px on all text.
- Weights: **400 and 500 only**. Never semibold/bold (the native app currently uses `.semibold` for titles – change it).

| Name | Size / line height | Used for |
|---|---|---|
| xs | 12 / 16 | Column headers, group labels, chips, notes under settings rows, kbd hints, sub-lines in Running now |
| sm | 13 / 20 | Default UI text: sidebar items, buttons, menu items, row sublines, status, dialog body |
| md | 14 / 20 | Session titles in the table, section headings in Settings, dialog titles, transcript prose (14/22) |
| lg | 16 / 24 | (reserved) |
| xl | 18 / 26 | Page titles in Settings ("General"), agent page h2 |
| 2xl | 24 / 32 | Orchestrator heading |
| code | 12 / 20 (code blocks), 12.5 inline | Transcript code, Diagnostics requests |

### 1.3 Spacing, radii, controls (`desktop.css:9-45`)

- Spacing scale (4 px grid with half steps): 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 32, 40, 48.
- Radii: 4 (tiny marks, kbd, remove-× in tags), 6 (controls, chips, tags, buttons), 8 (rows, fields, sidebar items, menu items, primary button), 12 (cards, panels, popovers, dialogs, window), full (switches, dots, avatars).
- One control height: **28 px** for every single-line control (buttons, selects, search, filter buttons). Padding `0 10`; with a trailing chevron/clear `0 8 0 10`. Gap 6. Radius 6. Font 13.
- Icon buttons in toolbars: 28×28 (title bar, pager) or 32×32 (`dk-tool--icon` in page toolbars); radius 6.
- Hairlines are 1 px (0.5 px for popover outlines and command-menu dividers).

### 1.4 Shadows and focus

| Use | Value |
|---|---|
| Window | `0 0 0 .5px rgba(0,0,0,.35), 0 24px 64px rgba(0,0,0,.35)` |
| Popover / dropdown / command menu / dialog (dark) | `0 0 0 .5px rgba(116,184,226,.2), 0 12px 28px -10px rgba(0,0,0,.6)` |
| Dropdown (light) | `0 0 0 .5px rgba(74,144,194,.3), 0 12px 32px -8px rgba(29,79,122,.16)` |
| Display popover | hairline ring + `0 16px 40px rgba(0,0,0,.3)` |
| Search suggestions panel | hairline ring + `0 12px 32px rgba(0,0,0,.14)` |
| Bulk bar (dark / light) | `0 0 0 .5px rgba(255,255,255,.1), 0 4px 12px rgba(0,0,0,.3)` / `… rgba(0,0,0,.4) … rgba(0,0,0,.16)` |
| Segmented control selected | `0 0 0 .5px rgba(0,0,0,.08), 0 1px 2px rgba(0,0,0,.08)` |
| Switch knob | `0 1px 2px rgba(0,0,0,.25)` |
| Card drop (cards with a lift) dark / light | `0 1px 2px rgba(0,0,0,.22), 0 2px 4px -2px rgba(0,0,0,.28)` / `0 1px 2px #17202a0a, 0 2px 4px -2px #17202a0f` |

Focus: keyboard focus only (`:focus-visible`). Buttons/rows: **2 px solid blue outline, offset 2** (table rows and list rows use offset −2, i.e. inside). Text fields: no outline; `0 0 0 1px blue@55%, 0 0 0 4px blue@16%` halo. Native: draw the ring yourself; do not use the default macOS focus ring (it is a different colour and radius).

### 1.5 Icons

Lucide icons (stroke 2, forced in `scale.css:100`) unless noted; Hugeicons via `src/shell/shell-icons`. Native: SF Symbols are acceptable substitutes where listed; use the Lucide SVGs where SF has no close match (keep stroke 2, size as given).

| Element | Icon (size) | SF Symbol fallback |
|---|---|---|
| Sidebar toggle | Hugeicons SidebarLeft (16) | `sidebar.left` |
| Back / Forward (title bar) | ArrowLeft / ArrowRight (16) | `arrow.left` / `arrow.right` |
| Search (title bar) | Hugeicons Search01 (16) | `magnifyingglass` |
| Nav: Orchestrator / Inbox / Sessions | Waypoints / Inbox / ListTree (16) | `point.3.connected.trianglepath.dotted` / `tray` / `list.bullet.indent` |
| Saved view rows | ListTree (16) | as Sessions |
| Saved views group chevron | ChevronDown / ChevronRight (12) | `chevron.down` / `chevron.right` |
| Row "more" | MoreHorizontal (14 in sidebar, 16 in toolbars) | `ellipsis` |
| Breadcrumb separator | ChevronRight (14) | `chevron.right` |
| New session | Plus (14) | `plus` |
| Filter button | ListFilter (14) | `line.3.horizontal.decrease` |
| Display button | SlidersHorizontal (14) | `slider.horizontal.3` |
| Ask Orchestrator toggle | Waypoints (16) | – |
| Search field | Search (16); empty-result Search (20) | `magnifyingglass` |
| Clear | X (12–16) | `xmark` |
| Sort | ArrowDown / ArrowUp (12) | `arrow.down` / `arrow.up` |
| Machines | Laptop / Monitor / Cloud (14) | `laptopcomputer` / `desktopcomputer` / `cloud` |
| Upload states (14) | uploaded CircleCheck (green), uploading Loader (blue, spins 1.2 s linear), waiting Clock3 (amber), retry CircleAlert (amber), stopped PauseCircle (faint), local HardDrive (muted) | `checkmark.circle`, `progress.indicator`, `clock`, `exclamationmark.circle`, `pause.circle`, `internaldrive` |
| Messages on teammate row | Radio (14, blue) | `dot.radiowaves.left.and.right` |
| Hide / Unhide | EyeOff / Eye (14) | `eye.slash` / `eye` |
| Pager | ChevronLeft / ChevronRight (16) | |
| Session primary action | SquareTerminal (16); View on web Globe (14) | `apple.terminal`; `globe` |
| More menu items | Globe, RefreshCw, Copy (14) | `globe`, `arrow.clockwise`, `doc.on.doc` |
| Title rename | Pencil (12, on hover); Check / X | `pencil` |
| Running now waiting row | Hugeicons/Lucide alert circle filled amber (14) + ArrowRight (14) | `exclamationmark.circle.fill` |
| Settings nav | ArrowLeft (Back to app), Settings2 (General), Blocks (All agents), Radio (Messages), Rocket (Starting agents), ShieldCheck (Sharing & privacy), CircleUser (Account), Activity (Diagnostics) | `arrow.left`, `slider.horizontal.3`, `square.grid.2x2`, `dot.radiowaves.left.and.right`, `paperplane`, `checkmark.shield`, `person.crop.circle`, `waveform.path.ecg` |
| Account menu | Settings (Settings…), Hugeicons PaintBoard (Appearance), Sun03 / Moon02 / Computer (Light / Dark / System) | `gearshape`, `paintpalette`, `sun.max`, `moon`, `desktopcomputer` |
| Agent tool logos | `HarnessLogo` – brand logo inside a circle (`.o-logo`), bg ink 10% mix; 20 px in rows, 16 px in sidebar, 36 px (radius 8) on agent page | ship the brand SVGs as assets |

### 1.6 Motion

| What | Duration / easing |
|---|---|
| Theme cross-fade | 300 ms |
| Dropdown open | `scale(.96) translateY(-4px)` → none, 220 ms `cubic-bezier(.2,0,0,1)`; submenus 160 ms; highlight "glow" glides between rows 180 ms |
| Dropdown check tick | stroke draw 280 ms, 40 ms delay |
| Command menu / dialog card in | `translateY(-6px) scale(.98)` + fade, 260 ms `cubic-bezier(.22,1,.36,1)`; scrim fade 200 ms |
| Display popover in | 140 ms (`dk-bulk-in`) |
| Bulk bar in | `translateY(8px)` + fade, 180 ms `cubic-bezier(.2,0,0,1)` |
| Reset / Save view slide-in | max-width 0 → 220 px 220 ms `cubic-bezier(.2,0,0,1)`, opacity 160 ms ease (`desktop.css:1882-1897`) |
| Switch | knob translateX 12 px, 150 ms |
| Toast in | `translateY(6px) scale(.98)` → none, 220 ms; auto-dismiss 2600 ms (`App.tsx:226`) |
| Details panel fold | grid column 320 ↔ 0, 280 ms `cubic-bezier(.32,.72,0,1)` |
| Pulses ("working…", "Looking at…") | opacity 1 → .35 → 1, 1.6 s (Orchestrator thinking 1.2 s) |
| Upload spinner | 1.2 s linear infinite |
| Settings search flash | row highlight 1600 ms |
| Reduced motion | all of the above become 1 ms |

---

## 2. App shell

### 2.1 Window

- Default 1360×860; min height 560 in the prototype. Native: keep the current native min size 980×650 (`relay-desktop/macos/.../MainWindowView.swift:37`) – the layout below holds at that width.
- Corner radius 12, full-size content view, transparent title bar; the sidebar column shows the blurred wallpaper (window material, §1.1), the main column is opaque.
- ≤900 px wide (prototype only): full-bleed, no radius. Not needed natively.

### 2.2 Layout grid (computed)

```
| sidebar 272 | main (flex)                                | right panel 288 (Orchestrator only) |
| title bar 40 (side part)  | title bar 40 (main part) |
```

- Title bar height **40** (`--as-head-h`, `desktop.css:1876`). It is split: the sidebar part (same material as sidebar) and the main part.
- Sidebar title bar: padding-left 108 (clears the traffic lights). Contains, left to right: sidebar toggle (28×28, at x=76, y=6), Back, Forward (28×28 each, gap 2, radius 6; disabled = opacity .35 dark / .45 light), then flex space, then Search (28×28) at the right edge of the sidebar part. Search button shows only in the sidebar part; when the sidebar is hidden it moves to the main title bar (title "Search ⌘K", `App.tsx:447`).
- Main title bar: padding `0 12 0 18`, background = main surface at 80% with `blur(16px) saturate(1.4)`, bottom hairline (inset `0 -1px 0 0 line`). Contents: breadcrumbs left, header action right.
- On the Orchestrator page the main title bar has **no hairline and no title** (`desktop.css:1818-1825`).
- Sidebar hidden (`data-side="hidden"`, stored in localStorage `agent-relay.desktop.sidebar`): sidebar column 0, main title bar padding-left 216 (traffic lights + toggle + back/forward + search sit over it).
- Main area: background main surface, 1 px hairline on its left edge.

### 2.3 Sidebar

Width **272**, padding `2 10 4`. Order top to bottom:

1. **Nav** (`App.tsx:280-285`): `Orchestrator`, `Inbox`, `Sessions`. **No counts beside the items** (`App.tsx:282`: "No counts beside the items: the sidebar stays a plain list of places").
2. **Saved views** group (collapsible): label button "Saved views" + ChevronDown 12 (ChevronRight when collapsed). Default views (`App.tsx:88-96`): `On the relay` (query `is:on-relay`), `Not uploaded` (query `upload:local`, grouped by machine). One view can be "Start" (opens at launch) – it shows a small `Start` tag. Hover shows a "…" button (22×22 at right 6) → menu: checkbox item `Open at start` (label becomes `Opens at start` when on) · divider · `Delete view` (danger). Empty state text: "Change the list, then choose Save view." (`App.tsx:702`). Stored in localStorage `agent-relay.desktop.saved-views`.
3. Flexible space.
4. **Footer**: a 1 px divider (ink 10%) across the full sidebar width (extends 10 px beyond the padding on both sides), then the account row: avatar 21 px circle, name 13/500 ink, chevron-down at the right. Row 34 high.

Removed compared with earlier designs / the native app (do **not** add back): "Your machines" section (now a filter in the Sessions Filter menu), per-item counts, live badges in the sidebar, the brand wordmark header, the status bar at the bottom of the window ("Live Agents on Relay: N").

Sidebar item (computed): height **30**, padding `0 6 0 7`, radius 8, gap 8, icon 16, text 13/400 muted (light `#3a444b`). Hover: bg `--hover`, text ink. Current: bg `--select`, text ink (light `#161d22`), weight **500**, icon ink.

Group label: 12/16 faint (light `#5f6b74`), padding `0 6`, margin `28 0 6`.

Account menu (click footer row; dropdown opens upward):
- `Settings…` (Settings icon)
- `Appearance` › submenu `Light` / `Dark` / `System` with check on current (Sun03 / Moon02 / Computer)
- Workspace line in the shell: workspace "Acme", meta "Connected" (`App.tsx:488`).

### 2.4 Breadcrumbs (main title bar, left)

| Route | Crumbs |
|---|---|
| Orchestrator | none |
| Inbox | `Inbox` |
| Sessions | `Sessions` |
| Session | `Sessions` › editable session title (see 4.6) |
| Settings | `Settings` › `<page>`; agent page: `Settings` › `Agents` › `<agent>` |

Crumb text 13, parent crumbs muted (clickable), last crumb ink 500. Separator ChevronRight 14 faint, gap 6.

### 2.5 Header action (main title bar, right)

On every page except Orchestrator: ghost button `+ New session` (Plus 14, text 13 muted → ink on hover, 28 high, padding `0 10`). Opens the New session dialog (§6.2).

### 2.6 History and shortcuts

- Back/Forward behave like a browser: two stacks (past/future); every route change pushes. Disabled when empty.
- `⌘K`: command menu. `⌘J`: Ask the Orchestrator (from any page; on non-session pages it goes to Sessions and opens the ask line). `/` or `⌘F`: focus the Sessions search. `⌘N` (**PROPOSED** natively; prototype has the header button only): New session. `⌘,`: Settings (native convention).

### 2.7 Command menu (⌘K)

- Scrim over the window (same as dialogs), card 600 wide, radius 12, popover surface + shadow, top offset 96 from the window top.
- Search row 48 high, padding `0 12 0 14`, gap 12, bottom hairline .5 px line. Placeholder `Jump to a session…` (in Settings: `Find a setting…`). Right: `↵` kbd (12/500 muted, padding `0 5`, radius 6, inset .5 px strong line).
- Groups: label 12/500 muted, padding `10 8 4`. Items 36 high, padding `0 8`, radius 6, gap 10, 13 ink; icon cell 20; hint text 13 muted right-aligned, max 40%. Highlight = pill bg `rgba(116,184,226,.06)` dark.
- Groups and items: `Go to` → Orchestrator, Inbox, Sessions. `Sessions` → each session title, hint `@agent` (own) or `<Owner>'s @agent` (teammate), harness logo as icon.
- No match: single item `Ask the Orchestrator about “<query>”` (`App.tsx:536`).
- Settings mode: group `Settings` listing every setting label with page hint (see §5.2).
- Footer 40 high, top hairline: left `Tab to jump between sections`; right `⌘ K to open` (kbd chips).

### 2.8 Toasts

Bottom centre, 28 from the window bottom. Padding `8 14`, radius 8, bg ink, text main surface 13. One at a time; 2600 ms.

---

## 3. Sessions page (`SessionsPage.tsx`)

### 3.1 Layout (computed, 1088 px main width)

- Page padding-top 24. The list runs edge to edge; header and cells share a **20 px** horizontal inset (`desktop.css:1827-1842`). No page title (the title bar says "Sessions").
- Header row (toolbar), 28 high, gap 8: **Search field** (flex, fills) · `Reset` link + `Save view` button (only when the view differs; slide in) · `Filter` button · Orchestrator toggle (Waypoints, icon-only) · `Display` button. Toolbar to table: 18 px.
- Table head, rows, pager below.

### 3.2 Search field

- 28 high, radius 6, bg `--v2-fill`, padding `0 8 0 10`, gap 6. Search icon 16 faint. Input 13 ink, placeholder `Search or filter…` (faint; empty when tags exist). Right: `/` kbd (12, padding `0 6`, radius 4, inset 1 px line) when empty, else a clear `X` button (aria "Clear search").
- Focused: bg main surface + field focus halo (§1.4).
- Applied filters render **inside** the field as tags before the text: 22 high, padding `0 2 0 8`, radius 6, bg ink 9%, 12 px, max-width 220 (ellipsis), with an 18×18 remove × (X 12, radius 4).
- Suggestions panel (opens on focus): 360 wide, 36 below field top, padding `8 10`, radius 8, popover surface, shadow (§1.4), listbox "Filters". Each group: label 12 faint, then wrapping chips 22 high, padding `0 6`, radius 6, inset 1 px line, 12 px; keyboard-selected chip = bg blue 16% + ring blue 45%. Footer: top hairline, padding-top 8, `Type to search titles, agents and projects`.
- Keys: `/` or `⌘F` focus; `↓` moves into chips; arrows/Home/End move; `Esc` back to the input (second Esc blurs); `Backspace` on empty input removes the last tag; `Enter` adds the first matching filter; typing filters the chips.

Filter vocabulary (`SessionsPage.tsx:37-54`, labels verbatim):

| Group | Chips (token) |
|---|---|
| Status | `Active` (is:active), `Idle` (is:idle), `Finished` (is:finished) |
| Read | `Unread` (is:unread) |
| Messages | `On the relay` (is:on-relay), `Not on the relay` (-is:on-relay) |
| Upload | `Uploaded`, `Waiting to upload`, `Local only` |
| Agent tool | `Claude Code`, `Codex` |
| Machine | one chip per machine: `MacBook Pro`, `Mac Studio`, `Cloud worker` |
| Updated | `Today`, `Last 7 days`, `Last 30 days` |

Rules: chips of the same group OR, different groups AND. A leading `-` negates and is shown as `Not …`. Extra tag kinds from elsewhere: `task:<x>` → `Task: <x>`, `by:<name>` → `By <Name>`, `project:<x>`, `@agent`. Teammates' sessions appear only for `is:on-relay`, `@…`, `by:` and `task:` queries. With no query the list label is `All sessions`.

### 3.3 Filter menu (Linear-style)

Button: ghost, `ListFilter 14` + `Filter`; when any filter from this menu is active: text ink, bg fill, inset ring, plus a blue count badge (16×16, radius 8, bg blue, white 12 px).
Menu (dropdown, §3.9 style): `Active` (7 px green dot, count right), `Unread` (blue dot, count) · divider · machines: `MacBook Pro` (Laptop 14, right hint `This Mac`), `Mac Studio` (Monitor 14, count), `Cloud worker` (Cloud 14, count). Machine is single-select; others toggle with a check.

### 3.4 Display popover

Button: ghost `SlidersHorizontal 14` + `Display`; a 6 px blue dot on the button when the display differs from default.
Popover: 280 wide, padding `6 12`, radius 12, main surface, shadow (§1.4), in 140 ms.
- Row `Grouping` – custom Select (26 high): `No grouping`, `Agent tool`, `Project`, `Status`, `Machine`, `Week`.
- Row `Show hidden sessions` – Switch.
- Section `Columns` (top hairline): chips 22 high, 12 px: `Agent tool`, `Model`, `Directory`, `Machine`, `Created` (pressed chip = fill + ink 18% ring). Default visible: `Machine`.
- Foot link `Reset display` (faint and disabled when already default).
Rows min-height 36, 13 muted.

### 3.5 Save view

- When filters/display differ from the default and from every saved view: `Reset` (muted underlined link) and `Save view` (secondary button) slide in right of the search.
- Dialog `Save view`: text "Keeps these filters and display settings in the sidebar."; field label `Name`, placeholder `e.g. On the relay this week`; duplicate error "A view with this name already exists"; buttons `Cancel` / `Save view` (primary, disabled when empty or duplicate). Enter saves.

### 3.6 Table

Grid columns (`SessionsPage.tsx:287-289`):
- Wide: `28px | minmax(0,1fr) | [optional columns] | 88 (Status) | 72 (Updated) | 64 (Messages) | 104 (Upload)`; optional widths: Directory 180, Model 140, others 112. Column gap 12.
- Narrow (container < 760): `28 | 1fr | 88 | 72 | 64 | 24` – optional columns hidden, Upload shows the icon only.

Header row: 32 high, 12/500 faint, bottom 1 px `--v2-line`.
- Checkbox "Select all" (selects the current page; indeterminate when partial).
- `Session` + total count (12/400 muted, margin-left 6).
- Optional column titles: `Agent tool`, `Model`, `Directory`, `Machine`, `Created`.
- `Status`, `Updated` (default sort: Updated, descending – active header text ink + ArrowDown 12), `Messages` (tooltip "On the relay: other agents and your team can message it"), `Upload` (tooltip "In Cloud: your team can read it"). Click a sortable header to sort; click again flips direction.

Row (computed): min-height **56**, padding `0 20`, gap 12. Zebra: odd rows ink 4%. Hover and selected: ink 5% on top. Cursor pointer; click opens the session. Hidden sessions (when shown) have the title in muted.

Cells:
1. Checkbox: 11×11, radius 2.5, inset ring ink 32% (hover 55%); checked = blue fill + white check. Hit area = 28 px cell.
2. Session: who-icon + text block.
   - Own session: harness logo 20. Teammate's: face 20 + a 12 px harness logo badge bottom-right.
   - Title 14/500 ink, one line, ellipsis. Unread: an 8 px blue dot before the title, margin-right 6.
   - Subline 13 muted: `@agent` when on the relay, else the harness label (`Claude Code` / `Codex`); then extra parts in faint with margin-left 10: `started by <Name>` (spawned) or the project name or owner; `Hidden` when hidden.
3. Optional columns: 13 muted, one line.
4. Status: 7 px dot + label 13. Active: green dot with 3 px green-22% halo, text ink. Idle: green-55%/faint mix dot, text muted. Finished: faint dot. Archived: 1.5 px faint ring, no fill. Labels: `Active`, `Idle`, `Finished`, `Archived`.
5. Updated: relative time, 13 muted, right-aligned, tabular digits (`Just now`, `6h ago`, `24h ago`, …).
6. Messages: own session → Switch (30×18; off track ink 16%, on `#2f7bb0`; knob 14 white). Teammate on relay → Radio icon 14 blue (read-only).
7. Upload: icon 14 + short label 13 (`UPLOAD_SHORT`, `SessionsPage.tsx:174`): `Local only`, `In 12 min`, `Uploading`, `Uploaded`, `Retrying`, `Stopped`. Colours: Uploaded icon green; Uploading icon blue spinning; waiting/retry text and icon `#b27a00`; local muted. Full labels (tooltips, details panel; `model.ts`): `Local only`, `Uploads in 12 min`, `Uploading…`, `Uploaded`, `Waiting to retry`, `Upload stopped`.

Grouping: a group header row (40 high, PROPOSED height; prototype uses table row styling) with checkbox (selects the group), group name 13/500 ink, count 13 faint. Week groups: `This week`, `Last week`, `Earlier`.

Keyboard (roving tabindex on rows): `↑`/`↓`/`Home`/`End` move, `Enter` opens, `Space` toggles selection, `Esc` clears selection. Focus ring inside the row (offset −2).

### 3.7 Pager

48 high, top 1 px line, padding `0 20`, 13 muted. Left: `Rows per page` + Select (26 high; 10/25/50/100; stored `agent-relay.desktop.page-size`, default 10). Right: range `1–9 of 9` (ink, margin-right 8) + ChevronLeft / ChevronRight icon buttons (28; disabled at the ends).

### 3.8 Bulk bar (selection)

Floats sticky at the bottom (16 from bottom, centred), 44 high, padding `0 6 0 16`, radius 12, gap 16, bg `#263240` dark / `#1a222b` light, text white-ish, shadow (§1.4), in 180 ms.
Contents: `N selected` · `Select all N` (link; only when not all selected) · separator (1×20, white 12%) · `Messages` + Switch · `Upload` + Switch · `Hide` / `Unhide` (EyeOff 14) · close X (clears selection). Mixed state switches show off.
Turning Upload off for uploaded sessions asks first: Confirm `Delete the Cloud copies?` – "Turning uploads off deletes this session from Cloud. It stays on this machine." (one) / "Turning uploads off deletes these N sessions from Cloud. They stay on this machine." (many); action `Delete from Cloud` (danger), `Cancel`.

### 3.9 Shared menu style (dropdown, computed)

Panel: popover surface (dark `#182a3e`, light `#fff`), padding 4, radius 12, shadow (§1.4), max-width 320 (long labels ellipsis + tooltip). Item 30.7 high (≈31), padding `0 10`, radius 8, gap 9, 13 muted → ink when highlighted; icon 16 (14 glyph) muted; right-side kbd/count 12 faint, padding-left 16. Separator 1 px `rgba(116,184,226,.18)` light / line dark, margin `4 6`. Danger item: red text and icon, red 8% (dark 14%) highlight. Highlight is one soft pill that glides between rows (180 ms). Type-ahead jumps to items. Opens 220 ms from the trigger edge.

### 3.10 Ask the Orchestrator (inline, on Sessions and Session)

Toggled with the Waypoints button or `⌘J`. An ask bar appears under the toolbar: Waypoints 16, input placeholder `Ask the Orchestrator about these N sessions…` (Session view: `…about this session…`), `⌘J` kbd (hidden on focus), send button 26 (ArrowUp 14). Suggestions: `Summarise these N sessions` / `Summarise this session`, `Which ones need me?`, `What's running on my other machines?`; session-only: `Ask @agent for a status update`, `What else is related to this?`. Answer card: question + scope label, Dismiss X, while thinking `Looking at …` (pulse 1.2 s, ~450 ms), then answer text, action buttons and `Continue in Orchestrator →`.

### 3.11 Empty states (prototype)

- No sessions at all: title **No sessions yet**, text "Sessions show up here as soon as you start Claude Code, Codex or another agent on this Mac." (`SessionsPage.tsx:494`).
- Nothing matches: Search 20 icon, **No sessions match**, button `Clear search and filters`.
Centred in the table area, title 14/500 ink, text 13 muted, max-width ~360.

---

## 4. Session view (`SessionView.tsx`)

### 4.1 Layout

Two columns: **details panel on the left** (default 320, min 260, max 480; resizable; open state + width persisted in localStorage `…details-open` / `…details-width`) | transcript (flex). Fold animates 280 ms. Panel: padding `24 20`, gap 24, 1 px hairline on its right. Fold button (SidebarLeft 16, 28×28) at top 24 / right 16: `Hide details`; when folded a `Show details` button sits at the transcript's top-left.

### 4.2 Primary action (top of details panel)

Full-width row of: primary button + secondary icon buttons (Orchestrator toggle, More "…").
- Own, headless (started by Agent Relay): `Take over in Terminal` (SquareTerminal 16).
- Own, running in an app: `Open in <App>` (e.g. `Open in Terminal`); not running: `Resume in Terminal`.
- Teammate's: `View on web` (Globe 14).
- While waiting for a take-over: `Waiting for its turn to end…` + `Interrupt now`.
Primary button: 32 high, padding `0 14`, radius 8, bg ink, text main surface 13/500; hover opacity .9; disabled .35.

More menu: `View on web` (own only), `Refresh transcript`, `Copy @agent` (when on relay), divider, `End agent…` (danger; headless own only).

### 4.3 Properties

Section heading `Session` (12/500 faint). Definition list 80 px label column | value; rows line-height 32; labels 13 muted, values 13 ink.
Rows: `Status` (dot + label), `Started by` (spawned only), `Agent` (harness label; tooltip = model), `Machine` (own) or `Person` (teammate), `Project` or `Folder` (path, middle-truncated keeping the last 18 chars).

Section `Sharing` (own sessions only):
- `Messages`: editable `@name` field (28 high, radius 6; pencil 12 on hover; allows `a-z 0-9 -`, lowercased) + Switch `Receive messages`. When off the value reads `Off`, or `Session ended` when it cannot be turned on.
- `Upload`: upload icon + label (tooltip "Only on this machine" / "Your team can read it in Cloud") + Switch. While waiting: link `Don't upload`.
Turning Upload off on an uploaded session: Confirm `Delete the Cloud copy?` – "Turning uploads off deletes this session from Cloud. It stays on this machine."

### 4.4 Transcript

- Scroll area padding `40 32 0`; column max-width **760**, centred; messages gap 24.
- Approval card on top when the session waits (`SessionRequest.tsx`): max 760, padding `16 16 12`, radius 12, bg amber 12% over fill; 8 px amber dot + head 12 muted `Waiting for your approval` / `Waiting for your answer`, optional `Urgent` tag (TriangleAlert 12), `+N more in Inbox`; title 14/500; effect line 13 muted; actions right: `Details` link / `Answer in Inbox`, `Deny` (X), `Approve` (Check, primary). After acting: outcome `Approved` / `Denied` / `Answered` + `Undo`.
- User message: right-aligned; header (name 13/500 muted + initials/face avatar 20) above a bubble: 14/22 ink, padding `12 16`, radius 12, bg ink 7%, max-width 85%. Attachments above the bubble: image preview 200×124 radius 8, file name 12 faint under it.
- Agent message: header only on the first of consecutive agent messages: logo 18 + harness label 13/500 ink. Then an activity line 13 faint `Read 3 files, searched 1 time` + chevron (click expands steps). Steps: 13 muted, gap 6, icons 14 faint – FileText `Read <code>`, Search `Searched for <code>`, FilePen `Edited <code>` (diff lines `+` green / `-` `#e5737a`), run → code block (radius 8, fill, head `8 12` with SquareTerminal + command 13 ink, bottom line; body `10 12`, 12/20 mono muted).
- Prose 14/22 ink; paragraphs; `- ` lists (disc markers faint, padding-left 20, gap 4); inline code 12.5 px, bg ink 7%, padding `1 5`, radius 4.
- Working indicator: `<Agent> is working…` 13 faint, pulsing.

### 4.5 Composer

Shown for headless own sessions and teammate sessions on the relay. Box: radius 12, fill 3.5% + inset line, padding `12 12 10 16`; translucent over the transcript (surface 55% + blur 8). Placeholder `Message @agent`. `Enter` sends, `Shift+Enter` newline. Send 32×32 radius 8 (blue, white ArrowUp; disabled = fill + faint). After sending: note `Delivered to @agent`.
Offline variants (from the shared chat): placeholder `<Agent> is offline – you can read this session, not write to it`; state lines `Online on your machine` (8 px green dot) / `Offline – open it on your machine to continue` / `Offline – <Name>'s machine isn't running it`.

### 4.6 Title editing (breadcrumb)

Click the title to rename (pencil on hover). Edit mode: input + `Use generated title` link + Done (Check) / Cancel (X). `Enter` saves, `Esc` cancels.

### 4.7 Confirms and toasts

- Take over: `Take over @x?` – active: "It's in the middle of a turn. Let it finish, or stop it now and continue in Terminal." actions `After this turn` (primary) + `Interrupt now`; idle: "It continues in Terminal, and you work with it directly from there." action `Take over`.
- End: `End @x?` – "The agent stops and leaves the relay. Its transcript stays." action `End agent` (danger).
- Toasts: `Taken over in Terminal – @x is yours now`, `@x finished its turn – taken over in Terminal`, `Opened …`, `Resumed in a new Terminal window`, `Transcript refreshed`, `Copied @x`, `@x ended`.

---

## 5. Settings (`SettingsPage.tsx`)

### 5.1 Shell in settings mode

The sidebar swaps to the settings nav (`SettingsPage.tsx:86-97`):
- `Back to app` (ArrowLeft; 8 px gap below it)
- `General` (Settings2)
- Group **Agents**: `All agents` (Blocks), then one row per **set-up** agent with its logo (16, radius 4): demo `Claude Code`, `Codex`, `Cursor`.
- Group **Relay**: `Messages` (Radio), `Starting agents` (Rocket)
- Group **Account & app**: `Sharing & privacy` (ShieldCheck), `Account` (CircleUser), `Diagnostics` (Activity)
The account footer stays. The title bar Back/Forward step through settings pages only.

### 5.2 Search (⌘K in settings)

Placeholder `Find a setting…`. Index (`SettingsPage.tsx:111-141`) – label → page hint: Theme, Text size, Open at login, Keep agents connected after you quit, Update Agent Relay, Check for updates automatically, Include beta releases (General); Connect an agent (Agents); Relay workspace, Reply from your phone, Teammates' messages start a turn, Sessions can put themselves on the relay, New agents join #general, Show relay messages in full, When messages arrive, per agent (Messages); Allow agents to be started on this Mac, Teammates can start agents here, Starting agent can send input, Starting agent can answer permission prompts, Agents at once, Apps waiting for approval (Starting agents); Upload sessions, Keep session history, Share usage and error reports (Sharing & privacy); Log out, Workspace, Check connection (Account); Copy a report for support, Recent requests (Diagnostics); plus each agent name (Agents). Choosing one navigates, scrolls the row to centre and flashes it for 1600 ms.

### 5.3 Page anatomy (computed)

- Page padding `48 32 32`; content column max **640**, centred; gap 24.
- Page head: title 18/26 /500 ink; subtitle 13/20 muted; gap 4; margin-bottom 4.
- Section: heading 14/20 /500 ink (+ optional sub 12/16 muted under it, + optional right-side control), gap 10, then the card.
- Card: radius 12, bg ink 3.5%, no border. Rows: padding `12 16`, min-height 52 (60 with a note), gap 16, divider 1 px ink 8% between rows.
- Row text: title 13/20 /500 ink; note 12/16 muted; optional link `How it works` / `Hide details` (12, muted, underlined) that reveals an extra 12/16 muted paragraph.
- Row control at the right: Switch, Select (custom menu, never native popup), secondary button (28, fill + inset line), quiet button (no fill, muted), primary small (32 high, padding `0 12`, radius 6, bg ink).
- Value + chevron rows (navigate): value 13 muted + ChevronRight 16 faint; the whole row is a button (Enter/Space).
- Disabled rows (`off`): title and note at reduced opacity, control disabled.
- Segmented control: padding 2, radius 8, bg ink 5%; segments 32 high (prototype; spec: 28), padding `0 10`, radius 6, 13 muted; selected = main surface bg, ink, shadow (§1.4).
- Stepper (`Text size`): same container: `−` (26 wide) · `100%` (13 ink, 44 wide centred) · `+`. Range 80–150 %, step 10.
- State badge: 6 px dot + 12 px text, gap 6: Connected (green), Needs attention (amber), Not connected / Not installed (faint).

### 5.4 General

Head: **General** – "How Agent Relay looks and runs on this Mac."
- **Appearance**: `Theme` – segmented `Match Mac` / `Light` / `Dark`. `Text size` – note "⌘+ and ⌘− work too." – stepper.
- **Startup**: `Open at login` – "Starts Agent Relay and its background service when you log in." (off). `Keep agents connected after you quit` – "Off: quitting takes your agents off the relay and pauses uploads until you open the app again." (on).
- **Updates**: `Agent Relay 2026.11.23 is available` – "You have 2026.11.5. The app reopens after installing." – primary `Update`. After updating the title reads `Agent Relay 2026.11.23 – up to date` with secondary `Check now`. `Check for updates automatically` – "Once a day. You choose when to install." (on). `Include beta releases` – "New features earlier; they may be less reliable." (off).

### 5.5 Agents (All agents)

Head: **Agents** – "The coding agents on this Mac that Agent Relay reads, messages and starts."
- **Set up** (attention first): row = logo 20 + name (13/500), note `Messages arrive during a turn` / `Messages arrive after the turn ends`, or for attention "Setup didn't finish – messages wait until a turn ends"; right: state badge + ChevronRight → agent page. Empty: `No agent is set up yet` – "Connect one below to see its sessions and message it."
- **Found on this Mac** – sub "Connect one to see its sessions and message it." – note `Installed on this Mac`, button `Connect` (toast `<Agent> connected`).
- **Also works with** – note `Not installed on this Mac`, quiet button `How to install`.
Demo agents: Claude Code (connected, during a turn, `~/.claude`), Codex (needs attention, after the turn ends, `~/.codex`), Cursor (connected), OpenCode (found), Gemini CLI, Grok, Devin (not installed).

### 5.6 Agent page

Header: logo 36 (radius 8) + name h2 18/500 + state badge under it; right: `…` icon button → `Disconnect` (danger; toast `<Agent> disconnected`, back to list).
Attention notice (amber 12% bg, radius 12, padding 12 16): **Setup didn't finish** – "Messages for <Agent> wait until a turn ends. Try again to let them arrive while it works." – quiet `Details` (`Hide details`), primary `Try again` (toast `<Agent> is set up`).
- **Messages**: `When messages arrive` – note "At the agent's next step, even in the middle of a task." / "A message waits until the agent finishes what it's doing." – Select `During a turn` / `After the turn ends`; How it works = agent-specific text (e.g. Codex: "During a turn needs Agent Relay's hook in ~/.codex/hooks.json and its rules in ~/.codex/rules/agent-relay.rules."). `Settings for all agents` – "Your phone, teammates, #general." – chevron → Messages.
- **Sessions**: `Open its sessions in` – note "<App> is installed." – Select (`Automatic`, `<App>`, `Terminal`). `Reads sessions from` – note = folder path – button `Change…`. Claude Code only: `Also upload cloud sessions` – "Your claude.ai sessions, read with your Claude Code sign-in." – How it works: "When you turn this on, macOS asks whether Agent Relay may use Claude Code's sign-in from your Keychain. Choose Always Allow so uploads go on in the background."
- **When Agent Relay starts it**: `Full access` – "Runs without permission prompts. Off: it may edit files; anything else asks, and you can answer from anywhere." (Claude: How it works "Starts Claude with --dangerously-skip-permissions.")

### 5.7 Messages

Head: **Messages** – "How messages between you, your teammates and your agents get through."
- (no title) `Workspace: Acme` – "Agents you put on the relay get a name anyone in Acme can message." – `Change` → Account.
- **Reaching your agents**: `Reply from your phone` – "Your messages from the phone continue a session as your own turns." – How it works: "Claude Code's tool approvals come to your phone too; other prompts stay on this Mac. Needs Claude Code 2.1.310 or later – Agent Relay installs its plugin, and a session that is already open needs /reload-plugins once. Keep the Mac awake and the session running." (on). `Teammates' messages start a turn` – "Off: they arrive as a note the agent reads when it's ready." – How it works: "On: a direct message from a teammate, or their agent, starts a user turn labelled with the sender. Channel posts and mentions always arrive as notes, and tool approvals still come to you." (on). `Sessions can put themselves on the relay` – "A session may turn on its own messages – never another session's." – How it works: "Through the private desktop socket, only for supported agents." (on). `New agents join #general` – "Off: agents are reached by direct message only." (off).
- **What you see**: `Show relay messages in full` – "Off: a short pointer in the terminal. The agent always gets the whole message." (off).
- **Per agent** – sub "Whether a message reaches an agent mid-task depends on the agent. Change it on its page." – one navigating row per set-up agent: logo + name, value `During a turn` / `After the turn ends` or the attention badge. Empty: `No agent is set up yet` (chevron → Agents).

### 5.8 Starting agents

Head: **Starting agents** – "Whether agents can be started on this Mac – by your agents, by you from elsewhere, or by teammates."
- `Allow agents to be started on this Mac` – "They run in the background as you, in the folder the request names, until they're released." (on). When off, every row below is disabled.
- **Who can start them**: `You and your agents` – value `Always`. `Teammates can start agents here` – "Workspace owners and admins." (off).
- **What the agent that started it may do**: `Send it input as you` – "Off: its messages arrive as notes, like any other agent's." (on). `Answer its permission prompts` – "Off: only you can. Teammates and other agents never can." (off).
- **Limits**: `Agents at once` – "A start beyond the limit is refused, not queued. An idle agent counts until it's released." – Select `No limit` / `1` / `2` / `4` / `8`.
- **Waiting for your approval**: `No app is asking right now` – "Apps that want to start agents here wait in this list until you allow or deny them." – `Refresh` (toast `Nothing new`).
- Foot note (12 muted): "Agents started here are addressed name@<machine>." (demo machine name).

### 5.9 Sharing & privacy

Head: **Sharing & privacy** – "What leaves this Mac, and what stays."
- **Upload sessions** – sub "Uploaded sessions can be read by your workspace. Sessions on the relay always upload." – radio rows: `Only sessions I choose` – "New sessions stay on this Mac until you turn on Upload for them." (default); `New sessions` – "Every new session uploads. Older ones stay on this Mac."; `All sessions, old and new` – "Sessions you turned off stay off."
- **On this Mac**: `Keep session history for` – "Older sessions are removed from this Mac. Uploaded copies stay." – Select `7 days` / `30 days` (default) / `90 days` / `1 year` / `Forever`.
- **Reports**: `Share usage and error reports` – "Which features you use and kinds of errors – never message text, paths or credentials." – How it works: "Linked to your Agent Relay account after sign-in. Searches, URLs and raw errors are never sent. Turning this off stops all of it." (on).

### 5.10 Account

Head: **Account** – "Who you're signed in as, and where your sessions go."
- Profile row: avatar + name (13/500) with the account email under it (12 muted; mock value in the prototype) – danger button `Log out…`.
- **Workspace**: `Acme` – "Shared sessions belong here. To switch, log out and sign in to another workspace." – value `Team plan`. Health row: state badge `Connected` – "Your sign-in and workspace access are checked automatically." – `Check now`.

### 5.11 Diagnostics

Head: **Diagnostics** – "When something isn't working: what the app sent, and what came back."
- `Copy a report for support` – "App version, settings and recent errors – no message text." – `Copy report` (toast `Report copied`).
- **Recent requests** (heading with `Failures only` + Switch on the right). Rows grid `6px | 1fr | auto | 52 | 64`, min-height 40: status dot (failed = red), `METHOD /path` in 12 px mono (ellipsis, full in tooltip), time, status code (`Pending`, `200`, `409` red), duration (`718 ms`).

---

## 6. Running now, New session, shared parts

### 6.1 Running now (Orchestrator right panel; `RunningNow.tsx`)

Panel 288 (min 240, max 440, resizable, foldable), left 1 px hairline. Head 40 high, padding `0 10 0 16`, title `Running now` 13/500 ink, fold button right. Folded: an icon button in the title bar with a count badge (13 px circle, bg `#74b8e2`, text `#0b1825` 9/600, `99+` cap; aria "Open running now, N tasks running").
Body padding `12 10 24`, gap 12:
- Waiting row (if any): 30 high, padding `0 6 0 7`, radius 8, bg amber 10% (hover 16%), text amber 13/500: alert icon 14 + `N wait on you` + ArrowRight 14 at the right → Inbox.
- Label `Tasks` 12 faint, padding `0 6`.
- Task rows 48 high, padding `6 6 6 7`, radius 8 (sidebar hover style): status icon 14 (green progress ring pie, or amber filled "!" when waiting) · name 13 ink + sub 12 faint (latest session title) · faces 16 (overlap −5, max 3, 1.5 px ring in surface colour) · agent count 12 faint. Click filters Sessions to `task:…` (or `@agent`).
- Empty: "Nothing is running. When an agent starts, it shows up here."

### 6.2 New session dialog (`NewSessionDialog.tsx`)

Card 520 wide, radius 12, popover surface. Head padding `14 12 10 20`: `New session` (14/500) + close X (aria "Close"). Body: textarea, top 1 px line ink 10%, padding `16 20`, 14/20, min 6 rows (~140), placeholder `What should the agent work on?`. Foot padding `10 12 12`, gap 10: three compact Selects (26 high, bg ink 6%, inset ink 10% ring, padding `0 6 0 8`, radius 6): Machine (`MacBook Pro` default), Agent tool (`Claude Code`, `Codex`), Project; right: `⌘↩` hint 12 faint + send 32×32 radius 8 (blue/white ArrowUp 16, aria "Start"; disabled = fill + faint until text exists). `⌘↩`/`Ctrl+Enter` starts; toast `Started <Tool> on <Machine>`.

### 6.3 Shared parts (`parts.tsx`)

- **Switch**: `role=switch`, 30×18, radius full; off ink 16%, on `#2f7bb0`; knob 14 white with shadow; 150 ms. Disabled opacity .4 (PROPOSED value; prototype uses the global disabled style).
- **Confirm**: `alertdialog` card 440 (§1.6 animation), padding 16, gap 12: title 14/500/20, body 13/20 muted, actions right: `Cancel` + optional extra + action (autofocused; danger red bg). Buttons 28 high, padding `0 10`, radius 6.
- **Select**: always a custom menu (never the native popup), trigger 26–28 high with ChevronDown 12; menu as §3.9.
- **Dialog keys**: `Esc` closes; `Tab` is trapped; focus returns to the opener.
- **Buttons**: secondary `dk-tool` (fill 3.5% + inset 1 px line, 13 ink); ghost (no fill; hover ink 8%) in toolbars, title bar, pager, bulk bar; quiet (no fill, muted); danger (red text / red bg in confirms); primary (ink bg); link (`dk-link`: muted, underline in line colour, offset 3); icon-only 24 (`dk-iconbtn`) in dialogs.

---

## 7. Differences from the current native macOS app (`relay-desktop/macos/Sources/RelayDesktop`)

### Shell (`WorkspaceShell.swift`, `Navigation.swift`)
- Native has a 64 px global header with brand mark + wordmark, search in the header, account button at the top right, and a 28 px status bar at the bottom ("Live Agents on Relay: N", session count). **Prototype**: 40 px unified title bar, no wordmark, no status bar; account lives in the sidebar footer; search is ⌘K + the Sessions search field.
- Native sidebar 244 wide, rows 34 high, section titles 11/500; settings-only content. **Prototype**: 272 wide, rows 30, labels 12/400, always present with Orchestrator / Inbox / Sessions + Saved views.
- Native has no Orchestrator, Inbox or Running now. These are new.
- Native "Back to sessions" button + "Details" (sidebar.right) toggle; details on the right. **Prototype**: breadcrumbs + browser-style Back/Forward; details panel on the **left**.
- Native page titles 15 semibold + subtitle ("This machine"). **Prototype**: no page title on Sessions; 500 weight max everywhere.
- Native colours (`CloudTheme.swift`): background `#14191f` / `#f9fafb`, sidebar `#10151b` / `#ffffff`, card `#1a2129`. **Prototype**: main `#0f1b29` / `#ffffff`, translucent sidebar material, popovers `#182a3e`. Replace the CloudTheme values with §1.1.
- Account menu: native has "Switch workspace…", "Settings…", "Update available", "Log out…" with confirmation dialogs. Prototype menu has `Settings…` and `Appearance`; Log out lives in Settings › Account. Keep the native sign-out confirmations (copy is fine) but move the entry point.

### Sessions (`LocalSessionsView.swift`, `SessionColumns.swift`, `SessionColumnSettings.swift`, `SavedSessionViewControls.swift`)
- Native columns: Session, Status, Project, Updated, Messages, Upload visible by default; optional Harness, Directory, Session ID, Model, Reasoning, Created; resizable widths (Session 420 …). **Prototype**: fixed columns Status/Updated/Messages/Upload; optional `Agent tool` (renamed from "Harness"), Model, Directory, Machine, Created; Project moves into the subline; Session ID and Reasoning dropped.
- Native "Table display" popover with "Group by", "Show hidden" checkbox, drag-to-reorder columns, "Reset to default", "Done". **Prototype**: `Display` popover (Grouping select, Show hidden sessions switch, column chips, `Reset display`) – no reordering.
- Native saved views live in a header popover ("Saved views", "Save current view"). **Prototype**: in the sidebar; save via `Save view` next to search.
- Native search placeholder "Search or filter sessions…". **Prototype**: `Search or filter…` with inline tags and a chip panel.
- Native empty texts: "No sessions found yet", "No sessions match these filters.", "Local sessions appear here as they are discovered." **Prototype**: §3.11 copy.
- Native bulk bar + "This removes the selected cloud copies…" long text. **Prototype**: floating dark bar + shorter confirm copy (§3.8).
- Native has no zebra stripes, no Filter menu, no pager (native uses cursor-based "Continue to search older local history"). Prototype pages 10/25/50/100. **Keep** native cursor loading for very large histories but present it with the pager (PROPOSED: the `›` button fetches the next cursor page).

### Session view (`LocalTranscriptView.swift`, `LocalSessionSidebar.swift`)
- Native details on the right with sections "Messaging" / "Receive messages", "View on web", "Refresh transcript" as buttons. **Prototype**: left panel, `Session` + `Sharing` sections, primary action button on top, the rest in the `…` menu.

### Settings (`SettingsView.swift`, `Navigation.swift`)
- Native panes: General, Providers, Opening sessions, Messages, Session sharing, Account, Updates, Diagnostics; groups "Preferences", "Sessions", "Account & app". **Prototype**: General (with Updates inside), Agents (All agents + one page per agent), Messages, Starting agents, Sharing & privacy, Account, Diagnostics; groups Agents / Relay / Account & app; `Back to app` on top.
- "Providers" → **Agents**; "Harness" → **Agent tool** everywhere.
- Native "Zoom" → **Text size** (80–150 %, ⌘+ / ⌘−). Native "Match system" → **Match Mac**.
- Native long explanatory paragraphs (Grok, OpenCode, Devin setups) move behind `How it works` on the agent page.
- Native "Spawned agents" / "Joining the relay" → **Starting agents** page.
- Native "Privacy" + "History retention" → **Sharing & privacy**.

### GTK port
Mirror the same structure: `gtk/src/ui/shell`, `sessions_page`, `settings_page`, `session_columns.rs` correspond to the Swift files above; apply the same changes. Use libadwaita only for window chrome; draw controls to match §1 (no Adwaita pill buttons, no Adwaita switch look).

---

## 8. States the prototype does not show (PROPOSED)

All PROPOSED designs reuse existing tokens and components. Wording follows the prototype voice: short, plain, what happened + what to do.

### 8.1 Loading
- **Sessions first load** (PROPOSED): keep the toolbar interactive; show 8 skeleton rows (56 high, zebra preserved): a 20 px circle + two bars (title 40% width, 14 high, ink 8%; subline 25%, 12 high, ink 6%), Status/Updated bars. Shimmer: none (static, like the prototype's calm style); fade rows in 160 ms when data arrives. Native app already has "Preparing sessions – Reading your local history." – show that as the empty-state text if loading takes > 2 s.
- **Session transcript** (PROPOSED): three placeholder blocks in the 760 column; the details panel renders immediately from the row data.
- **Settings agent states** (PROPOSED): state badge reads `Checking…` with a faint dot.

### 8.2 Errors
- **Sessions can't be read** (PROPOSED): empty-state slot: title `Couldn't read sessions`, text "Agent Relay couldn't reach its background service. It tries again on its own.", buttons `Try again` (secondary) and `Open Diagnostics` (link).
- **Transcript failed** (PROPOSED): inline card in the transcript column (fill, radius 12, padding 16): `Couldn't load this transcript` + `Refresh transcript`.
- **Action failed** (PROPOSED): toast with the failure, e.g. `Couldn't turn on messages – try again`; switches snap back. Native currently shows an alert "Could not change Receive messages" – replace with the toast.
- **Upload retrying**: already designed (`Retrying` / `Waiting to retry`, amber).

### 8.3 Offline / background service down
- (PROPOSED) A slim banner at the top of the main area (under the title bar, 36 high, amber 12% bg, 13 ink, padding `0 20`): `Not connected – messages and uploads wait until Agent Relay reconnects.` + link `Diagnostics`. Variants reuse native copy: `Reconnecting`, `Paused – Agents don't receive messages and nothing uploads.`, `No relay workspace – Connect a workspace in Settings › Messages.`
- Messages switches disabled with tooltip `Offline`. Composer uses the offline placeholder from §4.5.

### 8.4 Sign-in expired
- (PROPOSED) Same banner slot, blue 10% bg: `Agent Relay needs you to sign in again. Messages, session summaries and subscriptions wait until you do.` + primary small `Sign in again` (→ `Waiting for the browser…` while pending). Copy taken from native `WorkspaceShell.swift:79-85`.

### 8.5 Signed out
- (PROPOSED) Keep the native sign-in screen (`SignInView.swift`) but restyle with §1 tokens: centred 360 column on the main surface, no sidebar; heading 18/500, sub 13 muted, primary button full width 32 high.

### 8.6 Empty variants
- **No saved views**: already designed (§2.3).
- **Inbox empty / Orchestrator**: covered in Part B.
- **One agent tool only**: Filter/Display hide the `Agent tool` group and column chip (PROPOSED).
- **Hidden sessions only**: "No sessions match" + button `Show hidden sessions` (PROPOSED).

### 8.7 Long content (from the prototype's worst-case data)
Titles, agent names, paths and project names ellipsize on one line with the full text in a tooltip; RTL and emoji must render in titles; counts use tabular digits and `99+` caps in badges; the Settings worst case lists 13 agents – the Set up / Found / Also works with cards simply grow.
