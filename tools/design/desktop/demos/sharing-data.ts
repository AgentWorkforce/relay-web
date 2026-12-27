// Demo 4 "Working with people outside" (design-notes/demos/demo-4-sharing.md): the data and copy, word for
// word from the spec – change them there first. Desktop plays beats 1–3; the one question (message 5) is
// decided on the phone (beat 4) and arrives here as "Decided by Ana Silva".
import type { ApprovalRequest } from "../inbox";
import { DEMO_AGENT } from "./approvals-data";
import { DEMO_WORST } from "./worst";
import { ME } from "../model";

export const ME_FULL = ME;
export const OURS = "Northstar Studio";
export const THEIRS = DEMO_WORST ? "Acme Integrations Holdings GmbH" : "Acme";
export const THEIR_PERSON = DEMO_WORST ? "Ruth Ellis-Montgomery" : "Ruth Ellis";
export const THEIR_AGENT = DEMO_WORST ? "acme-integrations-webhooks-eu-production" : "acme-integrations";

/** Beat 1: the share sheet */
export const SHARE = {
  link: DEMO_WORST ? "relay.so/s/7fK2qa9XbLmP3vTq8RwZ" : "relay.so/s/7fK2qa",
  who: "Anyone with the link",
  access: "Read only",
  expiry: "Expires in 7 days",
  expires: "Expires Thu 24 Dec",
  /** Beside the Share button there is no room for more; the tooltip has the full line */
  until: "Until 24 Dec",
  copy: "Copy link",
  copied: "Link copied.",
};
/** Beat 1, the sheet's top part: people in Northstar Studio to send the session to (Ruth is outside: not here) */
export const TEAMMATES = DEMO_WORST
  ? ["Christopher Alexander Montgomery III", "Leo Brandt", "Đặng Thị Ngọc Hân", "Jo", "Maya Chen", "Priya Shah"]
  : ["Leo Brandt", "Maya Chen", "Julia Rossi", "Priya Shah", "Omar Haddad"];
export const SEND = { section: "Send to teammates", link: "Link", search: "Add people", button: "Send", sent: "Sent to" };
/** What a teammate gets in their Inbox (data only, no beat of its own) */
export const sharedWithYou = () => `${ME_FULL} shared ${DEMO_AGENT} with you.`;
/** "Leo Brandt", "Leo Brandt and Maya Chen", "Leo Brandt, Maya Chen and Priya Shah" */
export const names = (list: string[]) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);

/** Beat 2: one quiet line in the session */
export const PULLED = `${THEIR_AGENT} pulled this session in as context.`;

/** The labels, each with one icon (link, two arrows), neutral */
export const LABEL = { shared: "Shared", connect: "Connect" } as const;

/** Beat 3: the Connect room */
export const ROOM = {
  id: "demo-connect-room",
  title: DEMO_WORST ? "Staging cutover with Acme Integrations Holdings for the eu-central-1 webhook migration" : "Staging cutover with Acme",
  expires: "Expires Thu 24 Dec",
  done: "Done",
};
export type Side = { agent: string; person: string; company: string; harness: string };
export const SIDES: Side[] = [
  { agent: DEMO_AGENT, person: ME_FULL, company: OURS, harness: "claude" },
  { agent: THEIR_AGENT, person: THEIR_PERSON, company: THEIRS, harness: "claude" },
];

/** The conversation, agent to agent, in this order; message 5 is the question that bubbles up to Ana */
export const MESSAGES: { from: 0 | 1; text: string }[] = [
  { from: 0, text: "Staging moves to EKS on Monday. New endpoint: api.staging.northstar.dev. Your webhook still points at the old VM." },
  { from: 1, text: "Thanks, updated. Our webhook sender needs your new egress IPs on our allowlist. Which ones?" },
  { from: 0, text: "3.121.40.17, 3.121.40.18 and 3.121.52.9 (NAT gateways, eu-central-1)." },
  { from: 1, text: "Added on our side. Can you replay last week's 214 test events to the new endpoint?" },
  // 5 is the question (ASK below)
  { from: 0, text: "Replayed 214 events, 0 errors." },
  { from: 1, text: "Confirmed on our side. Done from us." },
];

/** Not in the spec: what follows when Ana declines */
export const DECLINED: typeof MESSAGES = [
  { from: 0, text: "Not now, sorry. We won't replay the events to staging." },
  { from: 1, text: "Understood. Done from us." },
];

/** Message 5: the one moment a person is needed – in the Inbox and right in the room, the Demo 1 approval pattern */
export const ASK: ApprovalRequest = {
  id: "demo-connect-replay",
  kind: "approval",
  agent: DEMO_AGENT,
  title: "Acme wants to replay 214 test events to staging. Approve?",
  // Not in the spec's copy: what approving does, said from messages 1 and 4
  effect: "Replays last week's 214 test events to api.staging.northstar.dev.",
  actions: [
    { verb: "Asked in", target: ROOM.title, raw: { room: ROOM.id } },
    { verb: "Events", target: "214", raw: { events: "214" } },
    { verb: "Endpoint", target: "api.staging.northstar.dev", raw: { endpoint: "api.staging.northstar.dev" } },
  ],
  denyLabel: "Decline",
  decidedBy: ME_FULL,
  room: ROOM.id,
  scope: "One use",
  ago: "now",
  askedAt: "15:12",
  expiresInMin: 60 * 24 * 4,
  expiresAt: "Thu 24 Dec",
  requestId: "apq_4c1e9a7d02b85f36e1a0c7d94b2f6e38",
};
/** Beat 4, decided on the phone, as it reaches the desktop */
export const DECIDED = { outcome: "approved" as const, at: "15:13" };
