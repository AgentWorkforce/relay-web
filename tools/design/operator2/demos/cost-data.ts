// Demo 2 – What the agents cost. The numbers are fixed in design-notes/demos/demo-2-cost.md and are the
// same on web, desktop and mobile: change them there first. Everything here is "est." – estimated spend.
// The sessions under each workstream are made up around those fixed totals so every row can be opened;
// the one that matters is infra-staging in AWS migration, the outlier of the story.

export type Split = "workstream" | "person" | "model";

export const WEEK = {
  label: "This week",
  range: "Mon 14 – Thu 17 Dec",
  total: 1284,
  sessions: 212,
  people: 9,
  lastWeek: 1020,
  change: 26,
};

/** Spend per day, Monday to Sunday – Thursday is today ("so far"), the weekend hasn't happened yet */
export const DAYS: { day: string; date: string; cost: number | null }[] = [
  { day: "Mon", date: "Mon, Dec 14", cost: 286 },
  { day: "Tue", date: "Tue, Dec 15", cost: 331 },
  { day: "Wed", date: "Wed, Dec 16", cost: 402 },
  { day: "Thu", date: "Thu, Dec 17 (so far)", cost: 265 },
  { day: "Fri", date: "Fri, Dec 18", cost: null },
  { day: "Sat", date: "Sat, Dec 19", cost: null },
  { day: "Sun", date: "Sun, Dec 20", cost: null },
];

export type Workstream = { id: string; name: string; cost: number; sessions: number; merged: number; review: number };
export const WORKSTREAMS: Workstream[] = [
  { id: "aws-migration", name: "AWS migration", cost: 486, sessions: 38, merged: 4, review: 1 },
  { id: "billing-export", name: "Billing export", cost: 274, sessions: 41, merged: 3, review: 0 },
  { id: "reliable-ci", name: "Reliable CI", cost: 198, sessions: 52, merged: 6, review: 0 },
  { id: "gtk-sidebar", name: "GTK sidebar", cost: 141, sessions: 27, merged: 2, review: 0 },
  { id: "other", name: "Other (no workstream)", cost: 185, sessions: 54, merged: 0, review: 0 },
];

export const PEOPLE: { name: string; cost: number }[] = [
  { name: "Ana Silva", cost: 402 },
  { name: "Leo Brandt", cost: 261 },
  { name: "Julia Kim", cost: 219 },
];
/** The six others, together – the total stays the same however it's split */
export const OTHER_PEOPLE = { count: 6, cost: WEEK.total - PEOPLE.reduce((a, p) => a + p.cost, 0) };

export const MODELS: { name: string; icon: string; cost: number }[] = [
  { name: "Claude Opus", icon: "claude", cost: 612 },
  { name: "Claude Sonnet", icon: "claude", cost: 388 },
  { name: "GPT-5 Codex", icon: "codex", cost: 201 },
  { name: "Other models", icon: "", cost: 83 },
];

export type Step = { text: string; cost: number; repeated?: boolean };
export type DemoSession = {
  id: string;
  repo: string;
  title: string;
  person: string;
  harness: string;
  model: string;
  cost: number;
  tokens: number;
  minutes: number;
  result: "merged" | "review" | null;
  steps: Step[];
  /** One evidence-backed suggestion – only where a step shows what would have helped */
  suggestion?: string;
  /** What went wrong, in a few words – shown on the session's row where it stands out */
  flag?: string;
};

/** The outlier: almost a third of AWS migration */
export const OUTLIER: DemoSession = {
  id: "infra-staging",
  repo: "infra-staging",
  title: "Bring up the staging cluster on EKS",
  person: "Ana Silva",
  harness: "claude",
  model: "Claude Opus",
  cost: 148,
  tokens: 4_900_000,
  minutes: 220,
  result: "merged",
  steps: [
    { text: "Wrote the cluster in modules/eks", cost: 22 },
    { text: "Ran terraform plan 11 times after the same IAM error", cost: 94, repeated: true },
    { text: "Fixed the role trust policy", cost: 18 },
    { text: "Opened the PR", cost: 14 },
  ],
  flag: "Repeated the same error 11 times",
  suggestion: "Step 2 repeated the same error 11 times. A cheaper model for retries (Claude Sonnet) would have cost about $19 instead of $94.",
};

// ---- Made-up sessions around the fixed totals ------------------------------------------------------------

const TITLES: Record<string, [string, string][]> = {
  "aws-migration": [
    ["infra-vpc", "Move the VPC peering to Terraform"],
    ["infra-rds", "Migrate the Postgres replica to RDS"],
    ["infra-dns", "Point the internal DNS at Route 53"],
    ["infra-iam", "Split the deploy role per environment"],
    ["infra-s3", "Copy the asset buckets to S3"],
    ["infra-alb", "Put the API behind an ALB"],
    ["infra-secrets", "Move secrets to Secrets Manager"],
    ["infra-logs", "Ship container logs to CloudWatch"],
  ],
  "billing-export": [
    ["billing", "Export invoices as CSV"],
    ["billing", "Add the tax column to the export"],
    ["billing", "Stream large exports in pages"],
    ["billing-api", "Expose the export over the API"],
    ["billing", "Email the export when it's ready"],
    ["billing", "Fix rounding in multi-currency rows"],
  ],
  "reliable-ci": [
    ["ci", "Retry the flaky upload step"],
    ["ci", "Cache node_modules between jobs"],
    ["ci", "Split the e2e suite into shards"],
    ["ci", "Quarantine the three flaky tests"],
    ["ci", "Pin the runner image"],
    ["ci", "Fail fast on lint errors"],
  ],
  "gtk-sidebar": [
    ["desktop-gtk", "Draw the sidebar with GtkListView"],
    ["desktop-gtk", "Keyboard navigation in the sidebar"],
    ["desktop-gtk", "Collapse the sidebar on narrow windows"],
    ["desktop-gtk", "Match the sidebar to the system theme"],
  ],
  other: [
    ["web", "Answer a question about the auth flow"],
    ["docs", "Update the setup guide"],
    ["web", "Look into a slow dashboard query"],
    ["scripts", "Write a one-off data cleanup"],
    ["web", "Explain the retry logic"],
    ["docs", "Proofread the changelog"],
  ],
};
const TEAM = ["Ana Silva", "Leo Brandt", "Julia Kim", "Omar Haddad", "Priya Nair", "Tom Baker", "Maya Chen", "Felix Braun", "Sara Kim"];
const MODEL_OF = [
  { model: "Claude Sonnet", harness: "claude" },
  { model: "Claude Opus", harness: "claude" },
  { model: "GPT-5 Codex", harness: "codex" },
  { model: "Claude Sonnet", harness: "claude" },
];
/** Tokens per dollar, from the outlier (4.9 M tokens for $148) – the same rate for every made-up session */
const TOKENS_PER_USD = OUTLIER.tokens / OUTLIER.cost;

const AGAIN = ["", " – follow-up", " – review fixes", " – tests", " – edge cases", " – cleanup", " – docs", " – second pass", " – metrics", " – rollback plan"];

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}

function sessionsOf(w: Workstream): DemoSession[] {
  const r = rng([...w.id].reduce((h, c) => h * 31 + c.charCodeAt(0), 7) % 100000);
  const fixed = w.id === "aws-migration" ? [OUTLIER] : [];
  const left = w.cost - fixed.reduce((a, s) => a + s.cost, 0);
  const n = w.sessions - fixed.length;
  // Uneven weights, so a few sessions cost more than most – but none comes near the outlier
  const weights = Array.from({ length: n }, () => 0.3 + r() ** 2 * 2.2);
  const sum = weights.reduce((a, b) => a + b, 0);
  const cents = weights.map((x) => Math.round((x / sum) * left * 100));
  cents[0]! += Math.round(left * 100) - cents.reduce((a, b) => a + b, 0);
  const made = cents.map((c, i): DemoSession => {
    const titles = TITLES[w.id]!;
    const [repo, base] = titles[i % titles.length]!;
    // Each title once; the next rounds are the follow-ups on the same piece of work
    const title = base + AGAIN[Math.floor(i / titles.length) % AGAIN.length];
    const m = MODEL_OF[Math.floor(r() * MODEL_OF.length)]!;
    const cost = c / 100;
    const read = Math.round(cost * 0.3 * 100) / 100;
    const pr = Math.round(cost * 0.15 * 100) / 100;
    return {
      id: `${w.id}-${i + 1}`,
      repo,
      title,
      person: TEAM[Math.floor(r() * TEAM.length)]!,
      harness: m.harness,
      model: m.model,
      cost,
      tokens: Math.round(cost * TOKENS_PER_USD),
      minutes: Math.round(8 + cost * 5 + r() * 20),
      result: null,
      steps: [
        { text: "Read the code it needed", cost: read },
        { text: "Made the change and ran the tests", cost: Math.round((cost - read - pr) * 100) / 100 },
        { text: w.id === "other" ? "Wrote up the answer" : "Opened the PR", cost: pr },
      ],
    };
  });
  const all = [...fixed, ...made].sort((a, b) => b.cost - a.cost);
  // The workstream's results go to its costlier sessions: merged first, then the one in review
  let merged = w.merged - fixed.filter((s) => s.result === "merged").length;
  let review = w.review;
  for (const s of all) {
    if (s.result) continue;
    if (merged > 0) (s.result = "merged"), merged--;
    else if (review > 0) (s.result = "review"), review--;
  }
  // The last step says what the session ended with – a PR only where there is one
  for (const s of made) s.steps.at(-1)!.text = s.result ? "Opened the PR" : w.id === "other" ? "Wrote up the answer" : "Summed up what it changed";
  return all;
}

const CACHE = new Map<string, DemoSession[]>();
export const sessionsOfWorkstream = (w: Workstream) => {
  if (!CACHE.has(w.id)) CACHE.set(w.id, sessionsOf(w));
  return CACHE.get(w.id)!;
};
export const workstreamOf = (id: string) => WORKSTREAMS.find((w) => w.id === id);
export const sessionOf = (w: Workstream, id: string) => sessionsOfWorkstream(w).find((s) => s.id === id);

// ---- Copy ------------------------------------------------------------------------------------------------

export const usd = (n: number) => `$${n === 0 ? "0" : n >= 100 ? Math.round(n).toLocaleString("en-US") : n.toFixed(n >= 10 ? 0 : 2)}`;
export const est = (n: number) => `${usd(n)} est.`;
export const tokensLabel = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} M tokens` : `${Math.round(n / 1e3)}k tokens`);
export const durationLabel = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`);
export const resultLabel = (w: Workstream) =>
  w.merged || w.review ? [w.merged && `${w.merged} ${w.merged === 1 ? "PR" : "PRs"} merged`, w.review && `${w.review} in review`].filter(Boolean).join(", ") : "–";

// ---- Worst case (dev-only, the review bar's "Worst case") ----
// Long workstream and person names, a five-figure week, a workstream with no merged work. Swapped in place,
// so every page that reads these lists sees the same data; switching back restores the story's numbers.
const STORY = { days: DAYS.map((d) => d.cost), week: { ...WEEK }, workstreams: WORKSTREAMS.map((w) => ({ ...w })), people: PEOPLE.map((p) => ({ ...p })) };
export function setCostWorst(on: boolean) {
  Object.assign(WEEK, on ? { ...STORY.week, total: 128_440, sessions: 21_384, people: 1_284, lastWeek: 96_210, change: 33 } : STORY.week);
  WORKSTREAMS.splice(
    0,
    WORKSTREAMS.length,
    ...(on
      ? [
          { ...STORY.workstreams[0]!, name: "AWS migration – eu-central-1 and us-east-2 with the blue/green cutover", cost: 48_612 },
          { ...STORY.workstreams[1]!, cost: 27_410.55 },
          { ...STORY.workstreams[2]!, name: "CI", cost: 19_800, merged: 0, review: 0 },
          ...STORY.workstreams.slice(3).map((w) => ({ ...w })),
        ]
      : STORY.workstreams.map((w) => ({ ...w }))),
  );
  PEOPLE.splice(0, PEOPLE.length, ...(on ? [{ name: "Aleksandra Wiśniewska-Kowalczyk", cost: 40_210 }, { name: "Jo", cost: 26_100 }, { name: "Julia Kim", cost: 21_900 }] : STORY.people.map((p) => ({ ...p }))));
  OTHER_PEOPLE.cost = WEEK.total - PEOPLE.reduce((a, p) => a + p.cost, 0);
  OTHER_PEOPLE.count = on ? 1_281 : 6;
  DAYS.forEach((d, i) => (d.cost = STORY.days[i] == null ? null : STORY.days[i]! * (on ? 100 : 1)));
  CACHE.clear();
}
