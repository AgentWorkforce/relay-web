# Working in relay-web

```sh
npm ci
npm run check
```

- Port Cloud behavior and UX through the existing /cloud/api contracts; do not invent auth, credential storage, sample-data mode or a general proxy.
- Hosted-only features require backend support. Never show a secret after creation.
- Reuse Cloud tokens/shell/components; page CSS stays in the legacy layer and brand.css supplies brand/status tokens. Follow Owner approval below for merge and deployment authorization.

## Agency and guidance

- Act autonomously on routine assigned work; ask forgiveness rather than permission. Preserve explicit production, release and credential gates.
- Ask the engineering leads or the session that assigned the work for guidance.

## Owner approval

Relay determines owner standing. Approval from the owner or a deemed owner, an
identity Relay verifies as having the owner's standing for the relevant
workspace and target, carries full owner authority within its approved scope.
This applies to the owner's authorized bot identities when Relay verifies their
standing. Follow the verified scope as the work and PR head change. A new
commit alone needs neither a new owner entry nor another request for approval.

Prefer Relay's signed approval path. While it is unavailable end to end, a
top-level approval in the owner's workspace's `#owner-decisions` channel
carries the same authority when Relay verifies the original sender as the
owner, the owner's authorized bot, or a deemed owner. Read the original entry
and confirm the sender, workspace and approved scope. Once signed approvals
work, use that channel as an audit log. A forwarded quote or a sender's claim
of standing cannot establish approval.

A scoped delegate grant follows Relay's verified scope and redemption
requirements. Owner approval does not change access controls, repository
protections or environment gates.

## Cross-repo context

- Before and during changes, understand how this repo fits the wider system; consult its repo map and related-repo docs where available.
- Check relevant agents’ summaries on Agent Relay and proactively contact owning agents about dependencies, adjacent changes and work in flight.

## Pull requests (when used)

- Open PRs ready for review. Keep `merge-train:hold` while required authorization or any merge gate is pending. Merge only after independent review and green required CI on the exact final head. Nobody approves their own work. When the head changes, get fresh independent review and CI on that head. An existing owner approval still covers changes within its verified scope.
- If you open a PR, immediately subscribe to its feedback through Agent Relay using [this skill](https://github.com/AgentWorkforce/skills/blob/main/skills/subscribing-relay-webhooks-and-writebacks/SKILL.md), and verify subscription readiness.
- Evaluate each review finding. Address applicable feedback and explain declined changes in the thread.
- A PR is not ready while feedback remains unaddressed or merge conflicts remain.
- When ready, alert the CODEOWNERS and the agent that spawned you on Agent Relay.
- Keep related open PRs from going stale: find their authoring agent on Agent Relay and coordinate; if that agent is no longer on the relay, escalate to the CODEOWNERS or the layered owner.
