# Desktop app – native implementation spec

Spec for rebuilding the desktop prototype (`tools/design/desktop/`) natively: SwiftUI on macOS as the reference, GTK/Rust with the same layout and wording.

- [Part A – tokens, shell, Sessions, Session view, Settings](part-a-shell-sessions-settings.md)
- [Part B – Inbox, approvals, Orchestrator, Message dialog, demos](part-b-inbox-orchestrator-demos.md)

Each part has a "differs from the current native app" list per screen and designs for states the prototype does not show. Anything marked **PROPOSED** is a suggestion, not a decided design.

The `?demo=1` bar, the data switch and the old `?v=1` concept are demo scaffolding; do not build them.

## Decisions (Florian, 2026-12-21)

1. **Sessions scope in v1:** your own sessions across all your machines. Teammates' sessions come later, with Groups.
2. **Cost:** hide cost (weekly total, per-row cost, repeated-error cost) until relay-control provides it. Keep the layout room for it.
3. **Inbox fields:** Undo is client-side (the decision is sent only after the 5-second undo window). Explain, effect, denyEffect, urgent and scope are agent output and come from the backend.
4. **Orchestrator v1:** the full page first; the inline ask line (⌘J) above the list and transcript comes later.
5. **Chat tab:** goes away. Chat with Skip becomes the Orchestrator; direct conversation with an agent happens in the Session view.
6. **Keyboard:** as listed in the spec (Inbox J/K/A/D/⌘Z, `/` search, ⌘K command menu, ⌘J ask line).
7. **Themes:** light and dark together in v1.
