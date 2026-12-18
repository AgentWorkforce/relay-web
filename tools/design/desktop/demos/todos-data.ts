// Demo 3 (planned work and to-dos), beat 5 – desktop. Ana's own to-dos and the session "Start with agent"
// opens. Titles and defaults word for word from design-notes/demos/demo-3-tasks.md – change them there first.

export type Todo = { id: string; title: string };

/** Ana's to-dos in the AWS migration (the other two to-dos belong to Leo and Julia, not shown on her Mac) */
export const DEMO_TODOS: Todo[] = [
  { id: "todo-teardown", title: "Tear down the old staging VMs" },
  { id: "todo-retries", title: "Use Sonnet for terraform retries" },
];

/** The picker's choices and its defaults on desktop: Claude Code, Claude Sonnet, This Mac */
// Same choices as the web's "Assign agent" (operator2/demos/TasksDemo.tsx); Codex switches the model to GPT-5 Codex
export const AGENTS = ["Claude Code", "Codex", "Cursor"] as const;
export const MODELS = ["Claude Sonnet", "Claude Opus", "GPT-5 Codex"] as const;

/** The session the beat starts: infra-retries, linked to the to-do it came from */
export const RETRIES = {
  todo: "todo-retries",
  agentName: "infra-retries",
  prompt: "Use Sonnet for terraform retries: when terraform plan fails with the same error again, retry with Claude Sonnet instead of Claude Opus.",
  result: "On it. I'm changing the retry step in modules/eks so a repeated terraform plan runs on Claude Sonnet.",
};
