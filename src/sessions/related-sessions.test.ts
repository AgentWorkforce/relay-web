import { expect, it } from "vitest";
import { isContinuation, splitChildren } from "./related-sessions";

it("keeps a continuation out of the subagents", () => {
  const children = [
    { id: "next-week", relationship: "continuation" },
    { id: "helper", relationship: "subagent" },
    { id: "unknown", relationship: null },
  ];
  expect(splitChildren(children)).toEqual({
    continuations: [{ id: "next-week", relationship: "continuation" }],
    subagents: [{ id: "helper", relationship: "subagent" }, { id: "unknown", relationship: null }],
  });
  expect(isContinuation({ relationship: "delegated" })).toBe(false);
});
