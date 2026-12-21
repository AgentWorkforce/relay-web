# Desktop spec, part B: Inbox, session requests, Orchestrator, Message dialog, demos

Status: written 21 Dec 2026 from the prototype as it stands (source and live build). For the engineer rebuilding the desktop prototype natively: SwiftUI on macOS is the reference, and the GTK/Rust port must match it in features, layout and wording.

- Prototype source (read-only): `relay-web-design/tools/design/desktop/`. File:line references below point there unless they name another path.
- Live build: https://agentrelay-desktop-prototype.vercel.app/desktop/ (`?demo=1` turns on Demo mode, `?demo=0` turns it off; the choice is remembered in localStorage, see `../demo.ts:12-27`).
- Decisions come from the call with Khaliq on 16 Dec 2026 (`design-notes/2026-12-16-khaliq-call.md`) and from the demo specs in `design-notes/demos/demo-{1..4}-*.md`. When copy differs between them, the demo spec wins.
- Every name in this document (Ana Silva, Leo Brandt, Acme, Northstar Studio, infra-staging and so on) is mock data from the prototype.

Legend:
- **BUILD**: product UI to build.
- **DEMO-ONLY**: shown only in Demo mode. Build it behind a demo or feature flag, or skip it.
- **SCAFFOLD**: prototype chrome. Do not build it.
- **PROPOSED**: not in the prototype. This is a design suggestion in the same language as the prototype.

---

## 0. Tokens used in this part

All values were measured in the live build with `getComputedStyle`, in both themes. Scale tokens are defined in `desktop.css:9-45`. Colour tokens come from `tools/design/operator/theme/agent-relay-theme.css:151-209` and `tools/design/operator2/v2.css:34-39`.

### Scale

| Token | Value |
|---|---|
| `--dk-space-0-5 / 1 / 1-5 / 2 / 2-5 / 3 / 3-5 / 4 / 5 / 6 / 8 / 10 / 12` | 2 / 4 / 6 / 8 / 10 / 12 / 14 / 16 / 20 / 24 / 32 / 40 / 48 px |
| `--dk-radius-xs / sm / md / lg / full` | 4 / 6 / 8 / 12 / 999 px |
| `--dk-text-xs / sm / md / lg / xl / 2xl` | 12 / 13 / 14 / 16 / 18 / 24 px |
| `--dk-control-h` | 28 px. The global button rule raises most buttons to a **32 px** minimum: that is what renders. |
| Font | Inter Variable, falling back to system-ui. Natively, use SF Pro on macOS and the system UI font in GTK, with weights **400 and 500 only**. |

### Colours

| Token | Light | Dark | Use |
|---|---|---|---|
| `--ar-ink` | `#20282e` | `#edf4fb` | primary text, primary button fill |
| `--ar-muted` | `#606b73` | `#a8b8c8` | secondary text, icons |
| `--ar-faint` | `#8d9ca7` | `#738394` | tertiary text, timestamps, counts |
| `--ar-blue` | `#4a90c2` | `#74b8e2` | approval tag, focus ring, links, notice badge |
| `--v2-fill` (in `.o2.v2`) | ink 3.5 % | ink 3.5 % | fields, cards, selected row |
| `--v2-hover` | ink 5 % | ink 5 % | row hover |
| `--v2-line` | ink 8 % | ink 8 % | hairlines, 1 px inner rings |
| `--v2-amber` | `#e8a200` | `#e8a200` | urgent, "waits on you" |
| `--v2-green` | `#1d9f73` | `#63d18b` | approved/answered, running |
| Deny red (literal) | fill `#d95b63` at 16 %, text `#e5767d` | same | Deny button, Denied tag |
| Question purple (literal) | fill `#a371f7` at 16 %, text `#b893f9` | same | Question tag and dot |
| Main content background (`.ui-as-main`) | `#ffffff` | `#0f1b29` | |
| `--aui-overlay` (popovers, dialogs) | `#ffffff` | `#182a3e` | |
| `--aui-shadow-popover` | `0 0 0 .5px rgba(29,79,122,.08), 0 12px 28px -10px rgba(29,79,122,.16), 0 1px 2px rgba(29,79,122,.05)` | `0 0 0 .5px #74b8e233, 0 12px 28px -10px #0009` | |
| Sidebar selected item | `rgba(74,144,194,.11)` | `rgba(116,184,226,.10)` | |

"ink N %" means `color-mix(in srgb, var(--ar-ink) N%, transparent)`. Natively, use `--ar-ink` with N % alpha.

### Two button kinds (`desktop.css:4774-4800`)

- **Primary** (`.dk-primary`, `desktop.css:188-210`): fill `--ar-ink`, text `--aui-surface` (white in light, `#0f1b29` in dark), 32 px tall, radius 8, padding 0 14, 13 px at weight 500. Hover: opacity 0.9. Disabled: opacity 0.35.
- **Secondary** (`.dk-tool`): fill `--v2-fill` with a 1 px inner ring of `--v2-line`, 28 to 32 px tall, radius 6, 13 px. Hover, open or expanded: the fill goes to ink 8 % and the ring stays.
- **Ghost**: secondary without fill and without ring until hover. Used for toolbar and title-bar tools, the Inbox filter button and quick filters.
- **Keyboard focus** on everything you can operate: a 2 px `--ar-blue` outline, 2 px outside. Full-width rows draw it 2 px inside instead. It shows on keyboard focus only, never on a mouse click (`desktop.css:4918-4935`). Natively: macOS focus ring, or GTK `:focus-visible`, in `--ar-blue`.
- **Transitions**: background and colour change over 150 ms (measured on buttons and suggestion rows). Chevrons rotate 180° over 150 ms `ease`.
- **Reduced motion**: every keyframe animation below is switched off under `prefers-reduced-motion`. Natively, honour *Reduce motion* (macOS) and `gtk-enable-animations` (GTK).

---

## 1. Inbox: BUILD

Source: `InboxPage.tsx`, `inbox.ts`; CSS `desktop.css:3150-3990, 4072-4160, 4403-4552`.

Product intent (Khaliq, 16 Dec): the Inbox is its **own area**, one click away. Notifications land there. It is not a filter on Sessions. Each approval carries enough context to decide without opening the session: a short summary from the agent, **Explain more**, and a link into the session that leads back. The file header records how desktop differs from mobile: *several requests from one session are separate rows on desktop, not a stack*. On desktop the list and the request sit side by side, so there is nothing to fold. Stacked cards are a phone pattern (Florian, 16 Dec; `InboxPage.tsx:6-8`). **Do not build swipe or stacked cards on desktop.**

### 1.1 Placement and shell

- Sidebar order: **Orchestrator**, **Inbox**, **Sessions** (`App.tsx:280-285`). Icons are lucide `Waypoints`, `Inbox` and `ListTree` (SF Symbols: `point.3.connected.trianglepath.dotted`, `tray`, `list.bullet.indent`). The sidebar shows **no counts** beside its items ("the sidebar stays a plain list of places", `App.tsx:282`).
- The Inbox page **hides the title bar**: the list starts at the very top, with search and filter in the first row (`desktop.css:3923-3929`). The sidebar keeps its row with the traffic lights, the sidebar toggle and back/forward/search.
- Route: `inbox` with an optional selected request id. Selecting a request **does not add a back/forward history step**; it only updates the address (`App.tsx:394-395`). Opening a session from a request does add a step.

### 1.2 Layout

A two-column grid, `minmax(280px, 360px) | minmax(0, 1fr)`, full height (`desktop.css:3157-3162`). The list measures 360 px at the default window size.

- **List column**: a 1 px `--v2-line` divider on its right. Rows: the filter bar (auto height), then the scrolling list.
- **Detail column**: rows: the scrolling request, then the sticky decision bar.
- **Below a 900 px window width** the detail column is hidden and only the list shows (`desktop.css:3823-3830`). PROPOSED native minimum window width: 900 px, so this case never occurs. If it does, push the detail as a full-width page with a back button.

### 1.3 Filter bar (top of the list)

`InboxPage.tsx:132-195`, `desktop.css:3171-3250`. Padding 8 top and bottom, 10 at the sides, gap 8.

**Search field** (fills the row):
- 28 px tall, radius 6, fill `--v2-fill`, padding `0 8 0 10`, 14 px search icon in `--ar-faint`, text 13 px.
- Placeholder and accessibility label: **"Search requests"**.
- Matches, case-insensitive, on the agent name **or** the title (`InboxPage.tsx:52-54`).
- Focused: a ring `0 0 0 1px blue 55 %` plus `0 0 0 4px blue 16 %`, and the fill changes to the surface colour (`desktop.css:363-369`).
- While there is text, a clear button shows: an 18 px circle, `--v2-hover` fill, 12 px ×, label **"Clear search"**.
- Esc clears the text and blurs the field.

**Filter button** (ghost style, right side):
- Shows the `ListFilter` icon 14, then a coloured 8 px dot when the kind filter is not All, then **"Waiting"** or **"Done"**, then the count in `--ar-faint` with tabular numbers, then a 12 px chevron.
- Accessibility label: `Show: Waiting, All` (the current view and kind).
- It opens a menu aligned to the trailing edge, with rows 28 px tall (`desktop.css:3931-3938`):

| Row | Right side | Checked when |
|---|---|---|
| Waiting | open count | view is Waiting |
| Done | decided count | view is Done |
| ─ divider ─ | | |
| ● All (grey dot `--ar-faint`) | count | kind is All |
| ● Questions (purple dot) | count | kind is Question |
| ● Approvals (blue dot) | count | kind is Approval |

Counts follow the current view (`InboxPage.tsx:118-123`). Labels are verbatim: "Waiting", "Done", "All", "Questions", "Approvals".

### 1.4 List rows

`WaitingRow`, `InboxPage.tsx:290-305`; `desktop.css:3259-3327`.

- A full-width button with three lines and an **8 px gap** between them. Padding 10 top and bottom, 20 at the sides. It measures **94 px** tall, the same for every row.
- A 1 px `--v2-line` hairline under every row and above the first one, edge to edge.
- Line 1 (12 px, `--ar-muted`): the harness logo (20 px circle), then the **agent name** (truncated), then right-aligned **when**:
  - normal: the `ago` value ("now", "4m", "1h"), in `--ar-faint`;
  - urgent approval: an amber `TriangleAlert` icon (12 px, stroke 2.25) and **"{n} min left"**, in `--v2-amber`. An urgent question shows the triangle and the `ago` value. Accessibility label: "Urgent, 12 min left".
- Line 2: the **title**, 14 px at weight 500, line height 20, one line ending in "…". The full title is the tooltip.
- Line 3: the **kind tag**, "Approval" or "Question". 12 px at weight 500, line height 16, padding 0 6, radius 6.
  - Approval: `--ar-blue` text on 16 % blue.
  - Question: `#b893f9` text on 16 % `#a371f7`.
- States:
  - hover: `--v2-hover`;
  - selected (`aria-current`): `--v2-fill`;
  - keyboard focus: a 2 px blue ring drawn inside.
- **Order** (`InboxPage.tsx:56-60`): urgent requests first, then the order they arrived in. The requests of one session (one agent) stay **together**, right after that session's first request.
- **Selection**: the selected request is the routed id, or the first row if there is none.

**Done rows** (`InboxPage.tsx:201-215`) have the same anatomy. "When" is the decision time ("14:02", "Yesterday"), and the tag is the **outcome**:
- **Approved** or **Answered**: `--v2-green` on 16 % green;
- **Denied**: `#e5767d` on 16 % `#d95b63`.

Done lists the newest decision first, followed by requests decided before this session.

### 1.5 Detail: the request card

`Detail`, `InboxPage.tsx:307-535`; `desktop.css:3443-3530, 3940-3990, 4072-4124, 4403-4425`.

The card is a column of at most 680 px, centred. Padding: 32 top, `clamp(20px, 5%, 40px)` at the sides, 16 at the bottom. A 24 px gap separates the parts. Top to bottom:

1. **Who** (`InboxPage.tsx:337-344`): the harness logo, then two lines.
   - Line 1: the **session title** as the Sessions list shows it (13 px at weight 500, line height 18, truncated).
   - Line 2: the **agent name** (12 px, `--ar-faint`).
   - Gap 10. A 4 px extra margin below.
2. **Title** (`h2`):
   - an approval shows its `title`; a question shows its `question`;
   - 24 px at weight 500, line height 32, letter-spacing −0.3 px;
   - wraps anywhere, never truncated.
3. **Tags row** (wraps, gap 8):
   - the kind tag, with padding 2 8 here;
   - a waiting approval adds the status **"Expires {HH:MM}"**: 12 px at weight 500 in `--ar-faint`, or in amber with the warning triangle when urgent;
   - then **"Counts as Deny when time runs out"**, 12 px in `--ar-faint`. "Deny" is replaced by the request's own deny label, for example **"Counts as Decline when time runs out"**;
   - a decided request shows the outcome tag instead: **"Approved 14:02"**, **"Denied 14:03"**, **"Answered 14:04"**.
4. **Effect**, for approvals:
   - With a `denyEffect` (the Demo 1 data, recommended for the product), a two-row definition list (`desktop.css:4403-4425`). Columns 64 px and 1fr, gap 12, rows 6 px apart. The labels are **"Approve"** and **"Deny"** (13 px, `--ar-muted`, line height 22). The values are 14 px, line height 22: the Approve value in `--ar-ink`, the Deny value in `--ar-muted`.
   - Without it: one paragraph with the effect, 14 px, line height 22.
5. **The agent's summary and Explain more** (`InboxPage.tsx:383-411`, `desktop.css:4072-4124`):
   - The agent's `note`, as a **quote**, inside curly quotes “ ”. A 2 px `--v2-line` left border, padding-left 14, 14 px, line height 20, `--ar-ink`. This text is the agent's own words; never present it as app copy.
   - When expanded, the `explain` paragraphs follow: the same left border, `--ar-muted`, 14 px, line height 20, 8 px between paragraphs.
   - A links row, padding-left 14 (aligned with the quote text), gap 16, 13 px:
     - **"Explain more"** or **"Explain less"**: a ghost text button 24 px tall in `--ar-ink` at weight 500, with a 14 px chevron that rotates 180° over 150 ms. Hover: `--v2-hover`. It is shown only when the request has `explain`. It starts collapsed every time a request opens.
     - **"See it in the session ↗"** (`ArrowUpRight` 14): a `.dk-link`, which is `--ar-muted`, underlined with the underline in `--v2-line` and offset 3 px, and turns `--ar-ink` on hover. It opens the session and passes the request id, so the session shows the way back (§2). For a request asked in a Connect room, the text is **"See it in the room ↗"** and it opens the room (Demo 4). It is hidden when the session is unknown.
6. **Wants to** (the action table, approvals only; `InboxPage.tsx:413-423`, `desktop.css:3581-3612, 4864-4866`):
   - a list with the accessibility label "Wants to", radius 12, fill `--v2-fill`;
   - each row is a grid `minmax(56px, max-content) | 1fr`, gap 16, padding 10 14, 13 px, line height 18, with a 1 px `--v2-line` between rows;
   - the verb is in `--ar-muted` ("Deploy", "Change a secret", "Plan", "Account", "Est. cost" …);
   - the target is in `--ar-ink` and wraps anywhere;
   - an optional note goes under the target in column 2: 12 px, `--ar-faint`, line height 16.
7. **Your answer**, for an answered question: the label "Your answer" (12 px at weight 500, `--ar-faint`), then the answer in curly quotes, 14 px.
8. **Details** (collapsed by default; `InboxPage.tsx:433-471`, `desktop.css:3948-3990`):
   - the toggle **"Details ⌄"**: 24 px tall, 13 px at weight 500, `--ar-muted`, turning `--ar-ink` on hover, chevron rotating 180°;
   - open, it shows a facts table in the same box style as Wants to, with label column `minmax(88px,128px)`:
     - **Asked**: the time;
     - **Covers**: the scope, for example "One use";
     - **Request**: the request id, for example `apq_…`;
     - **Raw request**: a **Show** / **Hide** link;
   - Show reveals the raw JSON: 12/18 monospaced, fill `--v2-fill`, radius 8, padding 12 16, wraps.

### 1.6 Decision bar (sticky at the bottom of the detail)

`InboxPage.tsx:473-530`; `desktop.css:3632-3734`.

- The bar sticks to the bottom of the detail scroll area and is filled with the main background. There is **no line above it**. Padding: 8 top, `clamp(20,5%,40)` at the sides, 24 at the bottom. Its content is at most 600 px wide, centred.
  - **Known prototype bug**: the fill is hard-coded `#0f1b29`, so in Light mode the bar is a dark strip (`desktop.css:3638`). Build it with the main background token (white in Light).
- **Approval**: two equal halves, 8 apart, each 36 px tall with radius 8. **Deny is on the left and Approve on the right**, the same sides as the swipe on mobile:
  - **Deny**: `X` 14, the label **"Deny"** (or the request's `denyLabel`, for example **"Decline"**), then the shortcut hint **"D"**. Fill `#d95b63` at 16 %, rising to 24 % on hover. Text `#e5767d`, 13 px at weight 500.
  - **Approve**: primary style, `Check` 14, **"Approve"**, then **"A"**.
  - The shortcut hints are quiet text, not boxes: 12 px at weight 400, opacity 0.55, 2 px left margin.
  - Contrast note: `#e5767d` on white fails WCAG AA for 13 px text. PROPOSED for Light: text `#c2414a`, same fill.
- **Question** (`InboxPage.tsx:494-528`):
  - First, the agent's ready answers, as a wrapping row with gap 8. The **first one is primary** (the suggested answer); the rest are secondary. Each option's `hint` is its tooltip. Click sends that answer.
  - Then a field row:
    - a textarea, auto-growing from 36 to 160 px, radius 8, fill `--v2-fill`, padding 8 12, 14/20, with a 2 px blue outline when focused;
    - placeholder **"Or type another answer"** when the agent offers options, otherwise **"Type your answer"**;
    - accessibility label "Your answer";
    - a primary **"Send ⌘↩"** button, disabled while the text is empty.
  - ⌘↩ (Ctrl+Enter in GTK) sends. Esc blurs the field.
- **Decided elsewhere** (Demo 1, beat 5): the buttons are replaced by a centred, quiet status, 36 px tall with a 1 px `--line` border, radius 8, 13 px `--ar-muted` (`desktop.css:4428-4434`). It reads **"✓ Already decided."**, or **"✓ Decided by {name}"** when the request names who decided. It is neutral and does not say which device.
- A **decided** request opened from Done shows **no bar**.

### 1.7 Decide, Undo, next

`inbox.ts:175-247`, `InboxPage.tsx:87-93, 261-272`; `desktop.css:3735-3821`.

- `UNDO_MS = 5000`. A decision is **held for 5 s before it is sent** (`inbox.ts:179, 202-211`). During that time the request is gone from Waiting (in state `sending`), and the **Undo bar** shows.
- After a decision, the **next request in the list is selected**, or the previous one when it was the last. A list can be worked through in one sitting.
- **Undo bar** (toast, `InboxPage.tsx:261-272`), `role="status"`:
  - Position: absolute, centred horizontally over the content area (the Inbox's positioned ancestor), 24 px from its bottom, at most `min(520px, 100%-48px)` wide.
  - Look: fill `--ar-ink`, text `--aui-surface`, which inverts per theme. Radius 8, padding `6 6 6 14`, 13 px.
  - Content:
    - an 8 px dot, green for approved/answered and `#d95b63` for denied;
    - the outcome word, **"Approved"**, **"Denied"** or **"Answered"**;
    - 8 px of space, then the request title in `--ar-muted`, truncated;
    - the button **"Undo ⌘Z"**: 28 px, radius 6, fill white 12 % (16 % in light), weight 500. The **⌘Z** is in a key box: 1 px inner ring of currentColor, radius 4, 11/16, opacity 0.5.
  - Enter: 220 ms `cubic-bezier(0.2,0,0,1)`, from opacity 0, +6 px y, scale 0.98.
  - A **2 px progress line** along its bottom edge (currentColor at 35 %) shrinks from full width to 0 over 5000 ms, linear. It shows the time left to undo.
  - **Prototype issue**: in Dark the bar is near-white and the white 12 % button fill is invisible. PROPOSED: button fill = ink-inverse 12 % (`--aui-surface` at 12 %).
- **Undo** (the button, or ⌘Z / Ctrl+Z anywhere in the Inbox while no text field has focus) takes back the latest unsent decision. The request returns to Waiting and is **selected again** (`InboxPage.tsx:98-102`, `inbox.ts:214-220`).
- After 5 s the decision is committed and moves to **Done** with its time.

### 1.8 Keyboard (Inbox open, focus not in a text field)

`InboxPage.tsx:95-116`.

| Key | Action |
|---|---|
| ↓ or J | next request |
| ↑ or K | previous request |
| A | Approve the selected approval |
| D | Deny the selected approval |
| Enter | on a question: focus the answer field |
| ⌘Z / Ctrl+Z | Undo the last unsent decision (ignored while a text field has focus) |
| Esc (in search) | clear and blur |
| ⌘↩ / Ctrl+Enter (in answer) | send |

Keys with ⌘, Ctrl or Alt held are ignored, except ⌘Z. GTK: use Ctrl in place of ⌘ everywhere.

### 1.9 Empty states (verbatim)

`InboxPage.tsx:198-257`, `desktop.css:4529-4552`. One quiet line, centred in its column, 13 px `--ar-muted`, line height 20, with **no heading and no illustration** (Florian, 17 Dec).

| Where | Copy |
|---|---|
| List, Waiting, nothing open | **Nothing waiting on you** |
| Detail, Waiting, nothing open | **To see what you decided, pick Done in the filter.** |
| List, Done, nothing decided | **Nothing decided yet** |
| Detail, Done, nothing decided | (empty) |
| List, search without results | **No matches for “{query}”** (curly quotes) |
| Detail, search without results | (empty) |

"Reset demo" under the empty line is **SCAFFOLD** (Current mode only).

### 1.10 Data model the UI needs

From `inbox.ts:9-47`:

- **Common**: `id`, `agent`, `title`, `ago`, `askedAt`, `note?` (the agent's summary), `explain?: string[]`, `urgent?`, `decidedBy?`, `room?`.
- **Approval**: `effect`, `denyEffect?`, `denyLabel?`, `actions: {verb, target, note?, raw}[]`, `scope`, `expiresInMin`, `expiresAt`, `requestId`.
- **Question**: `question`, `options?: {label, hint?}[]`.
- **Decision**: `{outcome: approved|denied|answered, answer?, at}`.

State is shared app-wide: the Inbox, a session's request banner and "Running now" all read the same store (`inbox.ts:1-4`). Natively: one observable store.

---

## 2. The request inside a session: BUILD

`SessionRequest.tsx:1-80`; `desktop.css:3832-3904, 4133-4156, 4560-4563, 4802-4811, 4857-4863`. It is rendered at the **top of the session's chat column**, above the transcript (`SessionView.tsx:254`). It is the same request as in the Inbox, and a decision made in either place counts in both.

- **Card**: at most 760 px wide, centred, 24 px bottom margin, padding `16 16 12`, radius 12, grid with gap 6, 14 px. **Fill: amber 12 % mixed over `--v2-fill`**, with no outline (Florian, 17 Dec).
- **Back button**, only when the session was opened from an Inbox request that is still waiting: a secondary button 32 px tall, `ArrowLeft` 14 in `--ar-muted`, **"Back to the approval in Inbox"**. It opens the Inbox with that request selected. When you arrive this way, the chat scrolls the card into view smoothly, 60 ms after rendering (`SessionRequest.tsx:19-24`).
- **Head line** (12 px, `--ar-muted`, wraps as whole parts):
  - an 8 px amber dot;
  - **"Waiting for your approval"**, or **"Waiting for your answer"** for a question;
  - when urgent, amber **"⚠ Urgent"** (triangle 12, stroke 2.25);
  - when the session has more than one open request, a right-aligned **"+{n} more in Inbox"** in `--ar-faint`.
- **Title**: 14 px at weight 500, wraps.
- **Effect** (approvals): `--ar-muted`, line height 20.
- **Actions row** (right-aligned, gap 8, 6 px top margin):
  - on the left, unless arrived via Back: the link **"Details"** for an approval, or **"Answer in Inbox"** for a question. Both open the Inbox at this request;
  - for an approval, then **Deny** (`X`, label or `denyLabel`, the red tint, 28 px, radius 6) and **Approve** (primary, `Check`, 32 px);
  - a question cannot be answered here; it goes to the Inbox.
- **Which request it shows**: the one you came from if it is still waiting, otherwise the session's first open request.
- **Just decided here** (`SessionRequest.tsx:25-40`): a compact row with padding 10 16 and no tint. It shows the outcome dot, then **"Approved"**, **"Denied"** or **"Answered"** (ink, weight 500), then the title in `--ar-muted`, truncated, then the link **"Undo"** on the right. It stays for the 5 s Undo window, then disappears. The next waiting request, if any, takes its place.
- No keyboard shortcuts A and D here. PROPOSED: none either; A and D are Inbox-only, so typing in the chat stays safe.

---

## 3. Orchestrator: BUILD

The Orchestrator page is the operator prototype's `AskPage`, shared with web, plus the **Running now** panel (`RunningNow.tsx`). It is wired in `App.tsx:479-486, 572-577`.

### 3.1 What changed on desktop (call, 16 Dec)

- The **"Message" button at the top of the Orchestrator is removed**: the Orchestrator is itself where you talk to agents (`App.tsx:559-566`). On the Orchestrator page the header has **no actions at all**: no "New session" either, because you ask in the chat. Every other page shows a **"+ New session"** ghost button in the header.
- The title bar on the Orchestrator is empty, with no breadcrumb. The page names itself in its heading (`App.tsx:316-318`).
- **No charts or KPIs.** The shared suggestion "What did the agents cost this week?" is **hidden** on desktop and replaced with **"What did my agents finish today?"** (`App.tsx:754-788`, `desktop.css:4392-4396`).
- The page stays mounted once opened, so the conversation survives a trip to a session and back (`App.tsx:385-386, 572-577`).

### 3.2 Chat column

Values measured in the live build; source `operator2/AskPage.tsx:450-530`, `operator2/ask.css`.

**Start state**: everything is centred vertically and horizontally in a 335 px column (the width at the default window), with a 24 px gap.

- **Heading**: the Agent Relay logo mark, then **"Ask about your {word}"**.
  - 24 px at weight 500, line height 32, letter-spacing −0.15 px.
  - The word rotates every **2600 ms** through `agents, sessions, tasks, overlaps, team, spend` (`AskPage.tsx:110`). It is coloured `--ar-blue`.
  - Rotation animation: the old word moves up 70 % and fades; the new one comes from 70 % below. Transform takes 500 ms `cubic-bezier(.2,0,0,1)` and opacity 400 ms `ease`. The slot's width animates over 400 ms.
  - Accessibility label: "Ask about your agents".
  - PROPOSED desktop wording: "team" and "spend" point at manager views, so consider dropping them. Keep them for now for 1:1 parity.
- **Composer** (`.ask-box`):
  - radius 12, fill `--v2-fill`, padding `12 12 10 16`;
  - ring: 1 px `--v2-line` at rest, **1 px `--ar-blue` at 55 % when focused**;
  - the editor is 14/24 with letter-spacing −0.15, a minimum height of 48 px on the start page and 22 px in the thread, and a maximum of 200 px before it scrolls;
  - placeholder **"Ask anything, or type @ to point at a person, agent or session…"**, in `--ar-faint`;
  - bottom bar:
    - left: **+** "Add context", a 32 px icon button in `--ar-muted`;
    - right: the **Send** ↑ button, 32 px, radius 8. Disabled while empty: fill ink 8 %, icon `--ar-muted`. Enabled: ink fill, inverse icon.
  - **Enter sends; Shift+Enter adds a new line.**
  - **"@"** opens a search tray over people, agents and sessions. ↑ and ↓ move through it, Enter or Tab picks, Esc closes. A picked item becomes a chip inside the text.
  - **+** opens the context tray **"Ask about"**, with these groups:
    - **Task**: "One task and its agents";
    - **Person**: "Only one person's agents";
    - **Agent**: "One agent's sessions";
    - **Session**: "One of the latest sessions";
    - **Time**: "Today, this week or this month".
  - The composer takes focus when the page opens.
- **Suggestions**: the head **"Suggestions"** (12 px at weight 500, `--ar-muted`), then 40 px rows with radius 8, padding 0 12, gap 10, 14 px `--ar-ink`, a 16 px icon, and an → arrow that appears on hover or focus. Hover is `--v2-hover` over 150 ms. The desktop rows, verbatim:
  1. "What did the agents get done this week?" (`ListChecks`)
  2. "Where are agents stuck right now?" (`CircleAlert`)
  3. "Which agents ran into each other?" (`GitCompareArrows`)
  4. "What did my agents finish today?" (`CircleCheck`)

**Thread state**:

- Your question sits right-aligned in a bubble: at most 80 % wide, padding 10 14, radius 12, fill `--v2-fill`, 14/22.
- The answer is shown without a bubble. First a **thinking state** plays its steps, about 550 ms each:
  1. "Searching the sessions", which becomes "Searched" with source chips;
  2. "Reading {n} session summaries";
  3. "Writing the answer", or "Putting it together" when the answer has a visual.
  It then collapses to **"Looked through {n} sessions"**.
- After that come the answer's lines, and link buttons with → (for example "Open tasks").
- The composer **docks at the bottom**: sticky, at most 680 px wide, with 64 px padding below and a 24 px fade from transparent to the main background above it, so text scrolls under it softly.
- The thread scrolls to the end on every new turn (smooth).

### 3.3 "Running now": the overview by work stream

`RunningNow.tsx:1-138`; `desktop.css:4176-4390`.

Khaliq's request: a short overview of what is running, grouped by work stream, that doesn't crowd the chat. On desktop it lives in a **right-hand panel**, not above the chat.

- **Panel**:
  - the shell's right panel, shown **only on the Orchestrator**;
  - default width **288 px**, resizable by dragging its inner edge between **240 and 440 px**;
  - title **"Running now"** in a 40 px head with a 1 px bottom hairline;
  - background transparent (the window's sidebar material), with a 1 px `--line` left border;
  - a fold button in the head (the sidebar-panel icon) hides it.
- **Folded**: the reopen icon carries a **badge** with the number of work streams running:
  - 13 px tall pill, minimum width 13, radius 7, fill `#74b8e2`, text `#0b1825` at 9 px weight 600;
  - a 2 px ring in the panel colour; it shows "99+" above 99;
  - accessibility label "Open running now, {n} tasks running".
  - Prototype gap: the badge colour is a dark-theme literal. PROPOSED: `--ar-blue` fill with white text in Light.
- **Content** (panel body padding `12 10 24`; 12 px between the blocks):
  1. **Waiting line**, only when something waits. It is a sidebar-style row 30 px tall with radius 8, fill amber 10 % (16 % on hover), text amber at weight 500. It holds the waiting status icon, then **"{n} wait on you"**, then a → arrow pushed to the right. Click opens the Inbox at the most pressing request: the first urgent one, otherwise the first.
  2. The label **"Tasks"** (12 px, `--ar-faint`, padding 0 6).
  3. One **row per work stream**:
     - a task, or a session without a task standing alone;
     - minimum height 44 px (48 measured), padding `6 6 6 7`, radius 8, 2 px between rows, hover `--v2-hover`;
     - status icon (14 × 14, see below);
     - two text lines:
       - the **task name** (13 px, `--ar-ink`, line height 20, truncated);
       - **what is being done right now**, which is the title of the session that moved last in it (12 px, `--ar-faint`, line height 16, truncated);
     - up to **3 overlapping faces** (16 px circles, a 1.5 px ring in the panel colour, overlapping by −5 px), with you first;
     - the **agent count** (12 px, `--ar-faint`, tabular, right-aligned);
     - tooltip `"{name}: you, Leo, 2 agents, 40% done, 1 waiting on you"`;
     - click filters Sessions to that task (`task:{id}`), or to `@agent` for a standalone session.
  - **Which streams appear**: those that contain a running session or a session with an open request.
  - **Order**: streams waiting on you first, then by the number of agents.
- **Status icon** (`RunningNow.tsx:71-90`):
  - **Waiting**: a filled amber circle (r 6.25) with a "!" cut out of it in the panel background: a bar 1.5 × 4.5 and a dot r 0.9.
  - **Running**: a 1.5 px green ring (r 6) around a pie whose fill is the share of the task's sessions that are finished or archived, at least 12 %, starting at 12 o'clock.
  - Running is `--v2-green` (`#63d18b` in dark); waiting is `--v2-amber`.
  - The icon reads without colour (Linear-style).
- **Empty**: **"Nothing is running. When an agent starts, it shows up here."** (13 px `--ar-muted`, 8 px margin).
- Panel colours are forced to the dark values (`desktop.css:4206-4213`). In Light, use the normal light tokens; that is the intent.

### 3.4 The inline ask line ("Ask the Orchestrator", ⌘J)

`OrchestratorInline.tsx:1-352`; `desktop.css:2837-3110`. This is part of the Orchestrator, but it lives on the **Sessions list** (under the toolbar) and in a **session** (at the top of the chat, above the request card).

- **Opening**: a ghost icon button with the `Waypoints` icon, whose tooltip is **"Ask the Orchestrator ⌘J"**.
  - Accessibility label: "Ask the Orchestrator about these sessions" on the list, "…about this session" in a session.
  - **⌘J** toggles the ask line on the list or session. From any other page, ⌘J goes to Sessions and focuses the line (`App.tsx:230-248`).
  - Esc on an empty field closes the line.
- **Bar**:
  - 36 px tall, radius 8, padding `0 4 0 10`, surface fill, 1 px `--v2-line` ring;
  - focused: the blue double ring (1 px at 55 % plus 4 px at 16 %);
  - contents: the `Waypoints` mark 16 in `--ar-muted`; the field (14 px); a **"⌘J"** key hint (12 px, 1 px ring, radius 4), hidden while focused; a 26 px send ↑ button (radius 6, ink fill, inverse icon, disabled `--v2-hover`/`--ar-muted`), labelled "Ask";
  - placeholder: **"Ask the Orchestrator about these {n} sessions…"** on the list, **"Ask the Orchestrator about this session…"** in a session.
- **Suggestions**: shown while focus is in the ask area, the field is empty and no answer is showing. They are pill buttons (radius 999, 1 px ring, 13 px, padding 4 10, hover `--v2-hover`) and keep focus on mousedown.
  - On the list: "Summarise these {n} sessions" (or "Summarise this session" when there is one), "Which ones need me?", "What's running on my other machines?".
  - In a session: "Summarise this session", "Ask @{agent} for a status update", "What else is related to this?".
- **Answer card**:
  - radius 8, fill ink 3 % over the surface, 1 px ring, padding `12 12 12 14`;
  - head: the question in `--ar-muted`; under it, **what it was about** (the list's filter label, or the session title) in 12 px `--ar-faint`; a 24 px **×** icon button labelled "Dismiss answer";
  - while it works: **"Looking at {n} sessions…"** or **"Looking at the session…"**, pulsing to opacity 0.45 and back over 1.2 s (`desktop.css:2856-2870`), for **450 ms**;
  - then the answer text (line height 1.5, at most 72 ch wide), then **action buttons** that act on the app. They wrap in a row with gap 4, radius 8, a 1 px ring and padding 6 10:
    - **filter**: `Filter` icon and a label, for example "Show the 3 running";
    - **open session**: the harness logo, the title, and the machine or owner in 12 px muted;
    - **message**: `MessageSquare`, **"Message @{agent}"**, which opens the Message dialog with a draft (§4);
  - then a quiet link **"Continue in Orchestrator →"**, which takes the question and answer to the Orchestrator page as its first turn.
- **One answer at a time**: a new question replaces it.
- Scope changes (another session, the list) reset it.
- The draft message for status updates is: "Quick status update, please: what's done, what's left, and is anything blocking you?" (`OrchestratorInline.tsx:32`).
- The search palette (⌘K) has the fallback item **"Ask the Orchestrator about “{query}”"** (`App.tsx:535-537`). Its placeholder is **"Jump to a session…"**.

---

## 4. Message dialog: BUILD

`MessageDialog.tsx:1-164`; `desktop.css:1294-1505, 1902-1935, 2666-2690`. It is opened from a "Message @agent" action (inline answers, the Orchestrator) and possibly pre-filled with a recipient and a draft. The pattern is X / Instagram "New message": **pick who first, then write**.

- **Overlay**: covers the window, with a scrim of `rgba(29,79,122,.12)` in Light and `rgba(32,40,46,.45)` in Dark, fading in over 200 ms. A mousedown on the scrim closes the dialog.
- **Card**:
  - width `min(100%, 520px)`, centred, radius 12, fill `--aui-overlay`, popover shadow;
  - entering: 260 ms `cubic-bezier(.22,1,.36,1)` from opacity 0, −6 px y, scale 0.98;
  - focus is **trapped** inside (Tab and Shift+Tab cycle). **Esc closes**, and focus returns to the control that opened it (`parts.tsx:27-70`).
- **Head**: padding `14 12 10 20`. The title **"New message"** (14 px at weight 500) and a 24 px **×** labelled "Close".
- **To row**: at least 44 px tall, padding 0 20, hairlines above and below. The label **"To"** (13 px muted), then one of two states:
  - **Search state**:
    - a borderless input 42 px tall, 14 px, with the placeholder **"Search agents on the relay…"**, focused;
    - it matches the agent name, the session title or the owner; a leading "@" is ignored.
    - ↑ and ↓ move the highlight; Enter picks.
    - Below it, a list at most 320 px tall, padding 8. The section label (12 px faint) reads **"On the relay"**, or **"{n} on the relay"** while searching.
    - Each option is 48 px tall, radius 8, a grid `20px | 1fr | fit-content(35%)` with gap 12, highlighted with `--v2-hover` (mouse hover sets the highlight). It shows:
      - the harness logo, plus the owner's face for a teammate's agent;
      - **@agent** (13/18 at weight 500) over the session title (12/16 muted);
      - on the right, where it runs: the machine name for your own agent, otherwise the owner's name (12 px faint).
    - No match: **"No agent on the relay matches “{query}”."**
  - **Picked state**:
    - a chip 26 px tall, radius 6, fill `--v2-fill`, holding the harness logo and **@agent** (weight 500, truncated);
    - when two agents share a name, it adds the machine or owner in 12 px muted;
    - a ✕ (18 px) labelled "Remove @agent";
    - Backspace on the empty field removes the chip.
- **Message** (only once someone is picked; it takes focus):
  - a borderless textarea at least 140 px tall, padding 16 20, 14/20;
  - placeholder **"What should @{agent} do or know?"**.
- **Footer**: padding `10 12 12 20`.
  - the hint **"Arrives in “{session title}” on {machine or owner}"** (12 px faint, truncated);
  - **"⌘↩"** (12 px faint);
  - the **Send** button: 32 px, radius 8, **`--ar-blue` fill with a white ↑**. Disabled: `--v2-fill` fill with a faint icon. Accessibility label "Send".
  - ⌘↩ / Ctrl+Enter sends.
- **After sending**: the dialog closes and a toast reads **"Sent to @{agent}"**.
  - Toast: fixed, 28 px from the bottom, centred, ink fill with inverse text, radius 8, padding 8 14, 13 px.
  - It enters with `ac2-pop` (220 ms, from +6 px y, scale 0.98, opacity 0) and is gone after **2600 ms** (`App.tsx:224-228`).
- **The current native app** has `MessageSheet` titled "Message an Agent", with a free-text address field "To: @name or agent@machine", a refresh button, the conversation history, a queue warning and "Cancel" / "Send" / "Queue Anyway" (`relay-desktop/macos/Sources/RelayDesktop/MessageSheet.swift:41-80`). Keep the native **delivery feedback** (queues when the recipient is offline; error text). PROPOSED, in the prototype's style:
  - when the picked agent is offline, the hint row reads **"{agent} is offline. The message waits until it's back."** and the button tooltip says "Queue";
  - a send error shows as a 12 px red line above the footer.

---

## 5. Demo mode and the five demos

### 5.1 What is scaffolding

**SCAFFOLD, do not build:**
- the **dev bar**, a fixed pill group 10 px from the bottom of the viewport (`App.tsx:604-618`, `desktop.css:2573-2600, 5336-5385`):
  - the **"Current | Demo"** segmented switch;
  - in Current mode, the data switch **"Sample data | Worst case | Empty | One | 1,284 rows"**;
  - in Demo mode, the groups **"Demo 1 ›"** and **"Demo 4 ›"**. Each arrow slides out that demo's step buttons (240 ms `cubic-bezier(.2,0,0,1)` width, 180 ms opacity; the chevron rotates 200 ms). Which groups are open is remembered in localStorage;
- the "Reset demo" link;
- the Mac wallpaper and the fake traffic lights (natively, the real window provides these);
- `ConceptV1.tsx`, `concept-data.ts` and `concept.css` (`?v=1`): the first concept, kept only for comparison (`main.tsx:1-3, 21-23`). **Superseded; do not build.**

**DEMO-ONLY, build behind a flag if the demo is to run natively:** the Demo 1 notification, the Demo 2 cost lines, the Demo 3 task card, and the Demo 4 share, Connect and labels. The product decision for most of them is "yes, eventually" (see each one below).

There are **no dev-bar groups for Demo 2 or Demo 3**: their UI is simply present in Demo mode. Demo 5 (Skills / CLAUDE.md analysis) has **no desktop UI** yet.

### 5.2 Demo 1: "Approvals from anywhere" (beats 5 and 6 on desktop)

`demos/ApprovalsDemo.tsx`, `demos/approvals-data.ts`; spec `design-notes/demos/demo-1-approvals.md`.

Demo data (all mock, agent **infra-staging**, session "Bring up the staging cluster on EKS", task "AWS migration", clock 14:42):

| id | Title | Urgent | Effect / Deny effect | Wants to |
|---|---|---|---|---|
| demo-terraform | Apply the Terraform plan to staging | yes, 30 min left, Expires 14:28 | Creates the EKS cluster, 3 nodes and the VPC in eu-central-1 (staging account). / Nothing is created; infra-staging stops and waits for you. | Plan: +14 to add · 0 to change · 0 to destroy; Account: staging (eu-central-1); Est. cost: ~$310 / month |
| demo-role | Create a deploy role for staging | – | Adds the IAM role ci-deploy-staging, limited to the staging cluster. / CI keeps deploying with the admin keys. | Role, Scope, Trust |
| demo-dns | Point staging.relay.dev at the new cluster | – | Moves staging.relay.dev to the new cluster's load balancer. / staging.relay.dev stays on the old cluster. | Record, From, To, TTL 60 s |
| demo-retry (question, fix-tests, Codex) | Should I also retry the upload once before failing? | – | options "Yes, retry once" / "No, fail right away" | – |

Dev-bar steps (the labels are verbatim; tooltips in parentheses). They are enabled in sequence only.

1. **"Start"** ("Ana at her desk, the DNS request open"). Restarts the demo data and opens the Inbox with **demo-dns** selected. All four requests are Waiting.
2. **"5 Decided on phone"** ("Beat 5: what Ana decided on her phone arrives"). The decisions arrive from another device: terraform **Approved 14:02**, role **Approved 14:03**, dns **Denied 14:03**, retry **Answered 14:04** ("Yes, retry once").
   - The list empties: **"Nothing waiting on you"**.
   - The DNS request that was open **stays in the detail**, with its decision bar replaced by **"✓ Already decided."** (neutral, no device named).
   - The rows move to Done.
3. **"6 New request"** ("Beat 6: infra-staging asks again"). The selection clears and the Inbox is empty.
   - After **1800 ms**, the same DNS request arrives again (id demo-dns-again, asked 14:41, expires 15:11).
   - Its row plays an **arrival glow**: a background of `#74b8e2` at 16 %, held for the first 30 % of **1600 ms**, then fading out (`desktop.css:4436-4450`). PROPOSED: drive this with `--ar-blue`.
   - A **macOS-style notification** appears at the top right (`ApprovalsDemo.tsx:52-71`, `desktop.css:4466-4527`):
     - 340 px wide, 16 px from the top and right edges, radius 12, padding 12, 1 px `--line` border;
     - background `rgb(19 34 52 / .92)` with a 20 px backdrop blur and shadow `0 12px 32px rgb(0 0 0/.35)`;
     - it slides in from +24 px x over 240 ms ease-out;
     - content: the Claude logo, then the head **"infra-staging needs you"** with a right-aligned **"now"** in faint text, then the body (the request title, 13/18 muted);
     - click opens the Inbox at that request; it auto-hides after **6000 ms**.
   - Ana then clicks **Approve**.

Native mapping:
- The notification is a **real system notification** (UNUserNotificationCenter on macOS, `GNotification` on GTK) with the title "{agent} needs you", the body set to the request title, and a click that opens Inbox → request. **BUILD that**; do not draw a fake banner.
- "Decided on another device" is product behaviour: **BUILD**. When a request is decided remotely while it is open, keep it on screen with "Already decided." or "Decided by {name}" until the user moves on.

### 5.3 Demo 2: "What the agents cost" (beat 6, desktop)

`demos/cost-data.ts`; used in `SessionView.tsx:158-168` and `SessionsPage.tsx:432, 566-580`; CSS `desktop.css:4554-4609, 4831-4859`. Spec: Ana sees only **her own** cost, with no team numbers and no charts.

- **Session details panel** (under "Session", after "Agent"), one fact per row with no "·" separators:
  - **Cost** `$148 est.`
  - **Tokens** `4.9 M`
  - **Model** `Claude Opus`
  Numbers are tabular and left-aligned.
- **Sessions list, filter bar**: a quiet **"Your week: $402 est."** at the end of the bar, 13 px `--ar-muted`, never wrapping.
- **Sessions list, the outlier row** (infra-staging): its subline ends with an amber flag: `TriangleAlert` 12, **"$148 est."** at weight 500, then **"Repeated the same error 11 times"**.
  - When space is tight, the folder text gives way first, then the reason, then the agent name. The amount is never cut.
  - The tooltip holds the full line.
- There are no dev-bar steps; this is always on in Demo mode. Product status: DEMO-ONLY for now. The cost rows in session details are a likely BUILD later.

### 5.4 Demo 3: tasks from a sentence (desktop beat 5)

`demos/TaskCard.tsx`, `demos/AgentPick.tsx`, `demos/todos-data.ts`; hooked in `OrchestratorInline.tsx:48-49`; CSS `desktop.css:4657-4760, 4880-4905`. Decision (Khaliq, 20 Dec): **tasks are web only. No task list on desktop.** Desktop can only turn a sentence into a task and start it from the card.

- **Trigger**: in the ⌘J ask line (Demo mode), a sentence matching `/tear down|staging vms/i`, for example *"We still need to tear down the old staging VMs once the new cluster is healthy. Leo can take it."* There is **no preset suggestion chip** for it.
- **Answer**: **"Added to AWS migration."**, followed by the **task card**:
  - fill `--v2-fill`, 1 px ring, radius 8, padding 12 16, gap 8, 8 px top margin;
  - head: a **16 px dashed circle** (1.5 px dashed `--ar-faint`) and the title **"Tear down the old staging VMs"** (14 px at weight 500);
  - the lines below are indented 24 px (the circle plus the gap) and are 13 px:
    - **"Leo Brandt"**, then in faint text **"No agent yet"**;
    - **"After: Bring up the staging cluster on EKS"** (faint);
    - the links **"Edit"** and **"Undo"**, gap 16.
- **Undo**: the card is replaced by the line **"↶ Removed from AWS migration."** (faint), which takes focus.
- **Edit**: the same card becomes a form, at most 420 px wide, gap 12, and focus moves into the title.
  - The title becomes an input: 32 px, radius 6, fill plus ring, 14 px at weight 500.
  - Below it, **"Via Orchestrator"** in faint text.
  - Then a definition grid (label column 88 px, 13 px, labels muted, aligned on the baseline):
    - **Owner**: a select over "Ana Silva", "Leo Brandt", "Julia Kim" …;
    - **Workstream**: "AWS migration";
    - **After**: "Bring up the staging cluster on EKS";
    - **Agent**: a select with the harness logo, over **"Claude Code"**, **"Codex"** and **"Cursor"**;
    - **Model**: a select over the models the chosen agent can run. Claude Code offers "Claude Sonnet" and "Claude Opus"; Codex offers "GPT-5 Codex"; Cursor offers all three. Changing the agent resets the model when it is not allowed;
    - **Runs on**: a select over the machines; this Mac reads **"This Mac (MacBook Pro)"**.
  - The defaults are **Claude Code · Claude Sonnet · This Mac**.
  - Footer, right-aligned: the secondary **"Done"** (back to the card, only if the title is not empty) and the primary **"Start with agent"**.
  - Esc inside the form leaves editing, not the whole answer.
- **Start with agent**: the card is replaced by **"infra-cleanup is working on it."**, which takes focus.
- Focus never falls to the page (QA, 20 Dec).
- Product status: the picker (Agent · Model · Runs on) mirrors the web's "Assign agent". **BUILD** when tasks ship.

### 5.5 Demo 4: "Working with people outside" (beats 1 to 3 on desktop, beat 4 arrives from the phone)

`demos/sharing.tsx`, `demos/sharing-data.ts`; CSS `desktop.css:4936-5110, 5135-5335`.

Dev-bar steps (the labels are verbatim). Each is enabled only after the one before it.

1. **"Start"** ("Ana in infra-staging; she shares it from the details"). Resets the demo: Demo 1's requests are marked decided, so nothing else is waiting. Opens the infra-staging session.
2. **"2 Pulled in"** ("Beat 2: Acme's agent pulls the session in"). Enabled after Ana has shared the link (beat 1 is played in the UI itself).
3. **"3 Connect"** ("Beat 3: the Connect room appears"). Adds the room and opens Sessions.
4. **"4 Decided on phone"** ("Beat 4: Ana approves on her phone"). Enabled once the room has asked its question.

**Beat 1: Share** (BUILD; the product is Relay Share).

- In the session details, under **Sharing**, there is a row **"Link"**. It is a single 32 px line: the value is **"Off"** in faint text, then after sharing **"Expires Thu 24 Dec"**. A 32 px ghost icon button **Share** (`Link2` 16) sits on the right, under the switches above it.
- The button opens a **share sheet**: a popover 320 px wide that opens below the button, or above it when there is not enough room. It is clamped 12 px inside the window, radius 12, overlay fill, popover shadow, and enters over 200 ms `cubic-bezier(.22,1,.36,1)`. Its accessibility label is "Share this session". It has two parts, divided by a hairline, each with padding 12, a gap of 8, and a 12 px label at weight 500 in faint text:
  - **"Send to teammates"**:
    - a chip field, at least 32 px tall, radius 8, fill plus ring, with a 2 px blue ring when focused;
    - its placeholder is **"Add people"**; it takes focus when the sheet opens;
    - the chips are 24 px, radius 6, with an 18 px face, the name and a ✕;
    - to its right, the primary **"Send"** button (32 px), disabled while no one is chosen;
    - suggestions appear under the field as an overlay list (rows 32 px, 18 px faces, at most 5, highlighted with `--v2-hover`) **only after typing or pressing ↓**;
    - keyboard: ↑ and ↓ move; Enter picks the highlighted person while typing or after moving, otherwise sends; Backspace on an empty field removes the last chip; the first Esc closes the suggestions and the second closes the sheet;
    - after sending: **"✓ Sent to Leo Brandt"**, or "Leo Brandt and Maya Chen", or "Leo Brandt, Maya Chen and Priya Shah" (13 px muted). People who were sent to drop out of the suggestions.
  - **"Link"**:
    - a read-only input with **relay.so/s/7fK2qa** (32 px, radius 8), selecting all on focus;
    - three rows with 14 px muted icons: `Globe` **"Anyone with the link"**, `Eye` **"Read only"**, `Clock3` **"Expires in 7 days"**;
    - a footer with a secondary **"Copy link"** button (`Link2` 14). It copies the link, closes the sheet, and shows the toast **"Link copied."**.
- The sheet closes on a click outside, on Esc (focus returns to the button), or when focus leaves it.
- **Labels**: once the link is copied or the session is sent, the session carries the label **"Shared"**, in its breadcrumb title and in its list row.
  - The label (`desktop.css:4940-4955`) is 20 px tall, padding 0 6, radius 6, a 1 px `--v2-line` inner ring (no fill), 12 px at weight 500 in muted text, with an icon: `Link2` 12 for **Shared**, `ArrowLeftRight` 12 for **Connect**.
  - It is deliberately neutral, so it stays distinct from group pills (filled) and tag pills (outlined #).

**Beat 2: Pulled in.** A quiet event line appears at the end of the transcript, above the chat field: `Link2` 14 and **"acme-integrations pulled this session in as context."** (13 px muted, 16 px top margin). It is **not** a notification. BUILD it as a transcript event type.

**Beat 3: Connect room** (BUILD: the product is Relay Connect, an agent-to-agent room).

- **List row**: at the top of Sessions, a row laid out cell for cell like a session's:
  - the title **"Staging cutover with Acme"** with the **Connect** label;
  - the subline **"infra-staging with acme-integrations, Acme"**;
  - the status **"Active"**, later **"Done"**;
  - the time **"Just now"**.
  - Enter or click opens it.
- **Room view**:
  - the breadcrumb is "Sessions › {room title} [Connect] Expires Thu 24 Dec" (expiry faint);
  - a left details panel 300 px wide:
    - **"Room"**: Status Active / Done; Started by infra-staging;
    - **"In the room"**: each side shows the agent (logo plus name at weight 500), then "{person}, {company}" faint and wrapping, never cut: "Ana Silva, Northstar Studio" and "Ruth Ellis, Acme";
  - the chat reuses the session's message components. Each sender is labelled with "{agent}" plus faint "{person}, {company}";
  - messages 1 to 4 arrive live, **one every 1600 ms**, starting 500 ms after the room opens;
  - while it is live, a **"{agent} is working…"** row;
  - Ana only watches: **no composer in the room**.
- **The question** (message 5, after the 4th message):
  - an amber 12 % block (radius 12, padding 12, 14 px) with the header "infra-staging asks Ana Silva";
  - the text **"Acme wants to replay 214 test events to staging. Approve?"**;
  - the link **"Open in Inbox"**, which becomes **"✓ Decided by Ana Silva"** once decided.
  - In the Inbox it is an approval with:
    - effect "Replays last week's 214 test events to api.staging.northstar.dev.";
    - Wants to: **Asked in** = room title, **Events** = 214, **Endpoint** = api.staging.northstar.dev;
    - the deny label **"Decline"** (so the buttons read "Decline D / Approve A", and "Counts as Decline when time runs out");
    - expiry "Thu 24 Dec";
    - **"See it in the room ↗"**.
- **After the decision**, made in the Inbox or on the phone (beat 4):
  - after 1200 ms, message 6 "Replayed 214 events, 0 errors.";
  - 1600 ms later, message 7 "Confirmed on our side. Done from us.";
  - 700 ms later, a centred faint **"Done"** line, and the status becomes Done.
  - The thread scrolls to the end smoothly on every change.
- An open Inbox detail for this request shows **"✓ Decided by Ana Silva"** in place of the buttons.
- Data for a teammate's Inbox (not shown as a beat): "Ana Silva shared infra-staging with you."

### 5.6 Demo 5: Skills and CLAUDE.md analysis

Not designed on desktop. Nothing to build from this prototype.

---

## 6. Interaction states and motion, in one table

| Element | Rest | Hover | Pressed | Focus (keyboard) | Disabled | Loading | Motion |
|---|---|---|---|---|---|---|---|
| Inbox row | transparent, hairlines | `--v2-hover` | (none) | 2 px blue, inset | – | – | bg 150 ms |
| Inbox row, selected | `--v2-fill` | `--v2-hover` | – | inset ring | – | – | – |
| New row (demo) | blue 16 % glow | – | – | – | – | – | 1600 ms ease-out, held for 30 % |
| Search field | `--v2-fill` | – | – | 1 px blue 55 % + 4 px blue 16 %, fill = surface | – | – | – |
| Filter button | ghost | ink 8 % | – | 2 px blue, offset 2 | – | – | – |
| Explain more / Details | ghost text | `--v2-hover` | – | blue ring | – | – | chevron 180°, 150 ms ease; content appears instantly (PROPOSED: 150 ms height + fade) |
| Deny | red 16 % | red 24 % | PROPOSED red 30 % | blue ring | – | – | 150 ms |
| Approve / primary | ink | opacity .9 | PROPOSED opacity .8 | blue ring | opacity .35 | PROPOSED: spinner replaces the icon while sending | 150 ms |
| Secondary (`dk-tool`) | fill + ring | ink 8 % | PROPOSED ink 12 % | blue ring | PROPOSED opacity .45 | – | 150 ms |
| Link (`dk-link`) | muted, underline `--v2-line` | ink | – | blue ring | opacity .45 | – | – |
| Undo bar | ink, inverse | – | – | – | – | 2 px progress, 5000 ms linear | in 220 ms `(.2,0,0,1)` |
| Toast | ink, inverse | – | – | – | – | – | pop 220 ms, gone after 2600 ms |
| Dialog | scrim fade 200 ms | – | – | focus trapped | – | – | card 260 ms `(.22,1,.36,1)` |
| Share sheet / popovers | overlay | – | – | – | – | – | 200 ms `(.22,1,.36,1)` from −6 px, scale .98 |
| Ask-line answer | – | – | – | – | – | "Looking at …" pulse 1.2 s | 450 ms, then the answer |
| Orchestrator answer | – | – | – | – | – | thinking steps, about 550 ms each | collapses when done |
| Heading rotating word | – | – | – | – | – | – | every 2600 ms; transform 500 ms, opacity 400 ms, width 400 ms |
| Running-now row | sidebar row | `--v2-hover` | – | blue ring | – | – | – |
| Dev-bar group | – | – | – | – | 0.4 | – | 240 ms slide (SCAFFOLD) |
| Demo notification | glass | slightly darker | – | – | – | – | slides in from +24 px x over 240 ms; auto-hide after 6 s |

Natively: map 150 ms ease to `.easeInOut(duration: 0.15)`. Map `cubic-bezier(.2,0,0,1)` to `.timingCurve(0.2, 0, 0, 1, duration:)`. Map `(.22,1,.36,1)` to `.timingCurve(0.22, 1, 0.36, 1, duration:)`. In GTK, use `Adw.TimedAnimation` with `EASE_OUT_CUBIC` as the closest match.

---

## 7. Differences from the current native app

Based on `relay-desktop/macos/Sources/RelayDesktop/` (`Navigation.swift`, `WorkspaceShell.swift`, `MessageSheet.swift`) and `relay-desktop/gtk/src/ui/`.

1. **Navigation**: the native app has only **Sessions** ("This machine") and **Settings** (`Navigation.swift:24-35`). The prototype has **Orchestrator / Inbox / Sessions** in that order, plus Saved views, and "Your machines" became a filter on the list.
2. **No Inbox in native.** The approval and question flow (list, detail, decision bar, Undo window, Done view, keyboard A/D/J/K/⌘Z) is entirely new. The native app only reports message stalls ("Stalled · n messages waiting · oldest m min", `RelayDesktopCore/InboxStallPresentation.swift`). That is a delivery diagnostic, not a user inbox.
3. **No request banner in sessions.** The amber "Waiting for your approval" card with Deny/Approve, "+N more in Inbox" and "Back to the approval in Inbox" is new.
4. **No Orchestrator in native**: no ask page, no "Running now" panel, no ⌘J ask line and no ⌘K fallback "Ask the Orchestrator about …".
5. **The message composer differs.** Native `MessageSheet` is a sheet titled "Message an Agent" with a free-text address ("To: @name or agent@machine"), history, and buttons Cancel / Send / Queue Anyway. The prototype has "New message" with a **searchable agent picker** (logo, @name, session title, where it runs), a chip, a contextual placeholder, the "Arrives in … on …" hint, a blue ↑ Send and ⌘↩. Keep native's queue and delivery logic and wire it into the new UI.
6. **Header**: in the prototype, "New session" sits in the header on every page except the Orchestrator, and there is **no Message button** on the Orchestrator.
7. **Back/forward in the title bar** (browser-like history) is new. Selecting an Inbox row does not create a history step.
8. **Sharing**: native has global "Session sharing" settings and per-session Upload/Messages switches. The prototype adds a per-session **Link** row with a **Share sheet** (send to teammates plus a link with access, scope and expiry), and **Shared / Connect labels**.
9. **Connect rooms** as list items with a read-only agent-to-agent chat are new.
10. **Cost in session details** ("Cost / Tokens / Model") and "Your week: … est." are new (Demo only for now).
11. **Sign-in banner**: native shows an orange strip "Agent Relay needs you to sign in again." with the sub-line "Messages, session summaries and subscriptions wait until you do." and a "Sign in again" button (`WorkspaceShell.swift:74-92`). The prototype shows no such state. **Keep the native banner** (see §8).
12. **Theme**: native uses `CloudTheme`. The prototype uses the operator/affectUI tokens of §0, with the sidebar as translucent window material (light `rgb(246 249 252/.88)` with blur 40 brightness 1.4 saturate 160 %; dark `rgb(10 21 32/.8)` with blur 40 saturate 180 %, `desktop.css:96-107`). On macOS, use `.sidebar` material.

---

## 8. States the prototype does not show: PROPOSED

Everything here is a proposal in the prototype's language: one quiet line, no illustrations, sentence case, verbs on buttons, the §0 tokens.

### 8.1 Loading

- **Inbox list, first load**: 4 skeleton rows at the real row height (94 px), with hairlines. Each has a 20 px circle plus an 80 px bar (line 1), a 70 %-wide 14 px bar (line 2), and a 56×16 tag bar (line 3). Fill `--v2-fill`, pulsing in opacity 1 ↔ 0.6 over 1.2 s, static under Reduce motion. The detail shows nothing until a request is selected. Show skeletons only when loading takes longer than 300 ms.
- **Detail, loading Explain more**, if fetched lazily: the toggle shows a 12 px spinner in place of the chevron, with the text "Explain more". On failure: the line **"Couldn't load the explanation."** plus the link **"Try again"**.
- **Decision sending** (after the Undo window, when the server is slow): the row is already in Done with the tag **"Sending…"** in faint text. On success it becomes the outcome tag.
- **Running now, first load**: 3 skeleton rows 44 px tall. Never show "Nothing is running" before the data has arrived.
- **Orchestrator**: unchanged (the thinking steps already cover it).

### 8.2 Error

- **Decision failed** (server rejected it, or the request expired meanwhile):
  - the request returns to Waiting and is selected;
  - an inline error line above the decision bar, 13 px in `#d95b63` (light `#c2414a`), with `CircleAlert` 14: **"Couldn't send your decision. Nothing was changed."** and the link **"Try again"**;
  - the Undo bar is replaced by a toast: **"Couldn't send. The request is back in Waiting."**
- **Request expired while open**: the bar is replaced, in the "Already decided." style, by **"⏱ Expired at {HH:MM}. Counted as Deny."** (with the deny label where set). The tags row shows a faint **"Expired"** tag in place of Expires. The request moves to Done with the outcome tag **"Expired"** (neutral grey: `--ar-faint` text on `--v2-fill`).
- **Inbox could not load**: the list column shows one line, **"Couldn't load your requests."**, and a secondary **"Try again"** button under it.
- **Message failed**: see §4, a red 12 px line above the footer: **"Couldn't send. {reason}"**. The draft is kept.

### 8.3 Offline (this machine has lost its connection to the relay)

- A **strip** at the top of the content area, 32 px, the full width of the main column, fill `--v2-fill`, 12 px `--ar-muted`, with a `WifiOff` 14 icon: **"You're offline. Requests and answers will update when you're back."** It is not dismissible and disappears by itself.
- **Inbox while offline**:
  - the decision buttons stay enabled, and decisions **queue**;
  - the Undo bar text becomes **"Approved · sends when you're back online"** and the Undo button stays available until the decision is sent;
  - queued rows in Done carry the faint tag **"Queued"**.
- **Running now** keeps the last data and adds a faint line under the "Tasks" label: **"Last updated {HH:MM}"**.
- **Orchestrator**: the composer stays usable. Sending shows the answer **"I can't reach your sessions while you're offline."** with no thinking steps.

### 8.4 Signed out or session expired

- **Signed out**: the app shows the native sign-in screen (as today). There is no Inbox, Orchestrator or Running now.
- **Sign-in expired**: reuse the native banner verbatim ("Agent Relay needs you to sign in again." / "Messages, session summaries and subscriptions wait until you do." / "Sign in again", or "Waiting for the browser…" while waiting). Restyle it in the prototype's tokens: 44 px, fill amber 10 %, text `--ar-ink`, the second line in `--ar-muted`, a primary 28 px button, sitting above the page in every area.
- In the Inbox while expired: the decision buttons are disabled at opacity 0.35, with the tooltip **"Sign in again to decide."**.

### 8.5 Permission expired or missing (approver rights changed, or the request now belongs to someone else)

- The detail bar is replaced, in the "Already decided." style, by **"🔒 You can't decide this anymore."** (use `Lock` 14, not an emoji) plus the link **"Why?"**, which opens a popover: **"{Workspace} changed who can approve {scope}. Ask an admin if this is wrong."**
- The row stays in Waiting with a faint **"View only"** tag and is skipped by J/K, A and D.
- If the request was handed to a teammate: **"✓ Decided by {name}"** (existing pattern).

### 8.6 Notification permission off (macOS / GNOME)

- On the first request that arrives while system notifications are off, show one dismissible line at the top of the Inbox list (12 px muted, `BellOff` 14): **"Notifications are off. You'll only see new requests here."** with the link **"Turn on"**, which opens System Settings › Notifications or the GNOME settings.

### 8.7 Many items

- More than 99 open requests: the filter count shows the real number. The Running-now badge shows "99+".
- Long titles: rows truncate with "…"; the detail title wraps (break-ui already applied).
- PROPOSED: no paging in the Inbox. Virtualise the list natively (`List` / `Gtk.ListView`).

---

## 9. Build checklist (short)

1. One shared request store: waiting, sending (5 s), decided, with remote decisions and new arrivals pushed in. It feeds the Inbox, the session banner, Running now and system notifications.
2. Inbox: two columns (list 280 to 360 px), no title bar, search, the Waiting/Done and kind filter menu, 94 px rows, the detail card with Approve/Deny outcomes, quote, Explain more, Wants to, Details, a sticky decision bar (fix the light background), Undo toast, keyboard J/K/↑/↓/A/D/Enter/⌘Z, the empty lines.
3. Session banner, including Back to the approval, +N more, Urgent, and the just-decided Undo row.
4. Orchestrator page (chat and composer, desktop suggestions, no Message/New session buttons) plus the Running now panel (288 px, 240 to 440 px, badge when folded).
5. ⌘J ask line on the list and in sessions, action buttons, "Continue in Orchestrator".
6. New message dialog with the agent picker and native delivery feedback.
7. Behind a flag: Demo 1 notification (use a real system notification), Demo 2 cost rows, Demo 3 task card and picker, Demo 4 share sheet, Shared/Connect labels, pulled-in event, Connect room.
8. The PROPOSED states from §8.
