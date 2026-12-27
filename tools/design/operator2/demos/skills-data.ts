// Demo 5 – Skills and CLAUDE.md. Data and copy are fixed in design-notes/demos/demo-5-skills.md: change them there
// first. Which sessions used a skill, and whose they were, is read from Demo 2's sessions (./cost-data.ts), never
// typed in – so every row opens and the people add up.
import { OUTLIER, sessionsOfWorkstream, workstreamOf, type DemoSession, type Workstream } from "./cost-data";

export type Skill = {
  name: string;
  /** What it's for */
  about: string;
  /** The line in the skill */
  instruction: string;
  /** Where it was used: the workstream, and which of its sessions */
  used?: { workstream: string; by: (s: DemoSession) => boolean };
};

/** A piece of work and its follow-ups, which are named after it ("… – tests") */
const work = (...titles: string[]) => (s: DemoSession) => titles.some((t) => s.title === t || s.title.startsWith(`${t} – `));

export const SKILLS: Skill[] = [
  { name: "gtk-ui", about: "Builds desktop views the GTK way", instruction: "Use the stock GTK widgets before you draw your own.", used: { workstream: "gtk-sidebar", by: () => true } },
  { name: "csv-export", about: "Formats and tests CSV exports", instruction: "Test every export with 100,000 rows.", used: { workstream: "billing-export", by: work("Export invoices as CSV", "Add the tax column to the export", "Stream large exports in pages") } },
  { name: "ci-flaky-tests", about: "Finds and quarantines flaky tests", instruction: "Run a failing test 20 times before you call it flaky.", used: { workstream: "reliable-ci", by: work("Retry the flaky upload step", "Quarantine the three flaky tests") } },
  { name: "aws-iam", about: "Fixes access errors in AWS", instruction: "For access errors, check the role’s trust policy first.", used: { workstream: "aws-migration", by: work("Split the deploy role per environment") } },
  { name: "pr-checklist", about: "Gets infra PRs ready for review", instruction: "Every infra PR includes the plan output and how to roll back.", used: { workstream: "aws-migration", by: (s) => s.result !== null } },
  { name: "eks-cluster", about: "Sets up EKS clusters", instruction: "Start new clusters from the template in modules/eks.", used: { workstream: "aws-migration", by: (s) => s.id === OUTLIER.id } },
  { name: "release-notes", about: "Writes the release notes", instruction: "One line per change, written for customers." },
];
export const skillOf = (name: string | undefined) => SKILLS.find((x) => x.name === name);

export type SkillUse = { skill: Skill; workstream?: Workstream; sessions: DemoSession[]; /** Who ran them, most sessions first */ people: string[] };
export function useOfSkill(skill: Skill): SkillUse {
  const workstream = skill.used && workstreamOf(skill.used.workstream);
  const sessions = workstream ? sessionsOfWorkstream(workstream).filter(skill.used!.by) : [];
  const count = new Map<string, number>();
  for (const s of sessions) count.set(s.person, (count.get(s.person) ?? 0) + 1);
  return { skill, workstream, sessions, people: [...count].sort((a, b) => b[1] - a[1]).map(([name]) => name) };
}
/** Every skill, most used first */
export const skillsByUse = () => SKILLS.map(useOfSkill).sort((a, b) => b.sessions.length - a.sessions.length);

/** The one gap of the story: a skill that was there, and the session that never loaded it */
export const GAP = {
  skill: "aws-iam",
  workstream: "aws-migration",
  session: OUTLIER,
  text: "The aws-iam skill covers the IAM error that came up 11 times, but the agent never loaded it. This line in CLAUDE.md tells it when to.",
  line: "On an AWS access error, load the aws-iam skill before retrying.",
};

export type Instruction = { name: string; /** What the agent did because of it */ did: string; instruction: string };
const fromSkill = (name: string, did: string): Instruction => ({ name, did, instruction: skillOf(name)!.instruction });
/** What the session did use, in the core's order. Only infra-staging has any */
const USED: Record<string, Instruction[]> = {
  [OUTLIER.id]: [
    { name: "CLAUDE.md", did: "Asked Ana before applying the plan to staging.", instruction: "Ask before you change anything in an AWS account." },
    fromSkill("eks-cluster", "Wrote the cluster from the team’s template: 3 nodes and a VPC in eu-central-1."),
    fromSkill("pr-checklist", "Added the plan output and the rollback steps to the PR."),
  ],
};
export const usedIn = (sessionId: string): Instruction[] | undefined => USED[sessionId];
