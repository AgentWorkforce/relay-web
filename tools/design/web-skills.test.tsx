// Demo 5 on the web: the Skills page counts Demo 2's sessions, and every row leads to a session that exists
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { OUTLIER, sessionOf } from "./operator2/demos/cost-data";
import { SessionSkills } from "./operator2/demos/Skills";
import { GAP, skillsByUse } from "./operator2/demos/skills-data";
import { SkillsDemo } from "./operator2/demos/SkillsPage";

it("counts each skill's sessions and people from the cost page's sessions, most used first", () => {
  const all = skillsByUse();
  expect(all.map((x) => [x.skill.name, x.sessions.length])).toEqual([
    ["gtk-ui", 27],
    ["csv-export", 21],
    ["ci-flaky-tests", 18],
    ["aws-iam", 5],
    ["pr-checklist", 5],
    ["eks-cluster", 1],
    ["release-notes", 0],
  ]);
  for (const { workstream, sessions, people } of all) {
    expect(new Set(people)).toEqual(new Set(sessions.map((s) => s.person)));
    for (const s of sessions) expect(sessionOf(workstream!, s.id)).toBe(s);
  }
  // The gap: the session that needed aws-iam isn't among those that loaded it
  expect(all.find((x) => x.skill.name === GAP.skill)!.sessions).not.toContain(OUTLIER);
});

it("leads from the session to the skill and back", () => {
  const go = vi.fn();
  const { unmount } = render(<SessionSkills sessionId="infra-staging" go={go} />);
  expect(screen.queryByRole("button", { name: "CLAUDE.md" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Instruction in eks-cluster" }));
  expect(screen.getByText("“Start new clusters from the template in modules/eks.”")).toBeInTheDocument();
  expect(go).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "aws-iam" }));
  expect(go).toHaveBeenLastCalledWith({ page: "skills", id: "aws-iam" });
  unmount();
  render(<SkillsDemo id="aws-iam" go={go} />);
  fireEvent.click(screen.getByRole("button", { name: /infra-staging/ }));
  expect(go).toHaveBeenLastCalledWith({ page: "cost", id: "aws-migration:infra-staging" });
});
