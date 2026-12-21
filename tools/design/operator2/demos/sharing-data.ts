// Demo 4 – working with people outside (core: design-notes/demos/demo-4-sharing.md). The web's part is
// beat 5, the manager's view: on the Product group's page infra-staging carries Shared and the room with
// Acme carries Connect; the room opens read only. Story, names and copy as the core fixes them – change
// them there first.

export type Agent = { name: string; harness: string; person: string; /** Set for people from outside */ company?: string };
export type RoomMessage = { from: "ours" | "theirs"; text: string } | { from: "ask"; text: string; decidedBy: string; decision: "Approved" | "Declined" };

/** The room's id in the URL: ?page=session&id=… opens the room, not a session */
export const ROOM_ID = "connect-acme-staging";

const STORY = {
  room: "Staging cutover with Acme",
  expires: "Expires Thu 24 Dec",
  expired: false,
  done: true,
  ours: { name: "infra-staging", harness: "claude", person: "Ana Silva" } as Agent,
  theirs: { name: "acme-integrations", harness: "claude", person: "Ruth Ellis", company: "Acme" } as Agent,
  session: { id: "staging", title: "Bring up the staging cluster on EKS", workstream: "AWS migration", tag: "Infra", person: "Ana Silva" },
  messages: [
    { from: "ours", text: "Staging moves to EKS on Monday. New endpoint: api.staging.northstar.dev. Your webhook still points at the old VM." },
    { from: "theirs", text: "Thanks, updated. Our webhook sender needs your new egress IPs on our allowlist. Which ones?" },
    { from: "ours", text: "3.121.40.17, 3.121.40.18 and 3.121.52.9 (NAT gateways, eu-central-1)." },
    { from: "theirs", text: "Added on our side. Can you replay last week's 214 test events to the new endpoint?" },
    { from: "ask", text: "Acme wants to replay 214 test events to staging. Approve?", decidedBy: "Ana Silva", decision: "Approved" },
    { from: "ours", text: "Replayed 214 events, 0 errors." },
    { from: "theirs", text: "Confirmed on our side. Done from us." },
  ] as RoomMessage[],
};

// The worst case (dev-only, ?worst=1): a long room name and company, a long agent name, an unbreakable
// endpoint, and a room past its date – "Expired", still read only
const WORST: typeof STORY = {
  ...STORY,
  room: "Staging cutover and webhook replay with Acme Integrations Europe",
  expires: "Expired",
  expired: true,
  done: false,
  theirs: { name: "acme-integrations-webhook-replay-eu-central-1", harness: "claude", person: "Aleksandra Wiśniewska-Kowalczyk", company: "Acme Integrations Europe GmbH" },
  session: { ...STORY.session, title: "Bring up the staging cluster on EKS with private node groups, IRSA and the new egress NAT gateways", workstream: "AWS migration and staging environment parity" },
  messages: [
    { from: "ours", text: "Staging moves to EKS on Monday. New endpoint: https://api.staging.eu-central-1.northstar-internal-services.northstar.dev/webhooks/acme/v2/events. Your webhook still points at the old VM." },
    ...STORY.messages.slice(1, 4),
    { from: "ask", text: "Acme wants to replay 214 test events to staging. Approve?", decidedBy: "Bartholomew Fitzgerald-Montgomery III", decision: "Declined" },
  ],
};

export let SHARING = STORY;
export function setSharingWorst(on: boolean) {
  SHARING = on ? WORST : STORY;
}

/** "Ruth Ellis, Acme" – people from outside always with their company */
export const withCompany = (name: string, company?: string) => (company ? `${name}, ${company}` : name);
