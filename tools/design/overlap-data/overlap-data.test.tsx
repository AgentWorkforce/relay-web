import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OverlapData } from "../operator2/OverlapData";
import { masked, parseOverlapFile, timeToAct } from "./contract";
import { allowed, readLocal } from "./local-data";
import sample from "./sample.json";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "overlap-data-"));
  mkdirSync(join(dir, "repo"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllGlobals();
});
const put = (path: string, mode = 0o600, body: unknown = sample) => {
  writeFileSync(join(dir, path), JSON.stringify(body));
  chmodSync(join(dir, path), mode);
  return join(dir, path);
};

it("reads a private file outside the repository and refuses every other one", () => {
  const repo = join(dir, "repo");
  expect(readLocal(put("real.json"), repo).incidents).toHaveLength(sample.incidents.length);
  expect(() => readLocal(put("repo/real.json"), repo)).toThrow(/outside the repository/);
  put("repo/..real.json");
  expect(() => readLocal(join(repo, "..real.json"), repo)).toThrow(/outside the repository/);
  symlinkSync(join(repo, "real.json"), join(dir, "link.json"));
  expect(() => readLocal(join(dir, "link.json"), repo)).toThrow(/outside the repository/);
  expect(() => readLocal(put("shared.json", 0o644), repo)).toThrow(/only you can read/);
  expect(() => readLocal("real.json", repo)).toThrow(/absolute/);
  expect(() => readLocal(put("old.json", 0o600, { ...sample, deleteBy: "2020-01-01T00:00:00Z" }), repo)).toThrow(/delete-by/);
});

it("answers only this page on loopback", () => {
  const ask = (host: string, site?: string, method = "GET") => allowed({ method, headers: { host, ...(site ? { "sec-fetch-site": site } : {}) } });
  expect(ask("127.0.0.1:5174", "same-origin")).toBe(true);
  expect(ask("localhost:5174", "same-origin")).toBe(true);
  for (const site of ["same-site", "cross-site", "none", undefined]) expect(ask("127.0.0.1:5174", site)).toBe(false);
  expect(ask("evil.test:5174", "same-origin")).toBe(false);
  expect(ask("127.0.0.1:5174", "same-origin", "POST")).toBe(false);
});

it("drops fields the views don't show and refuses a malformed file", () => {
  const extra = { ...sample, secret: "x", incidents: [{ ...sample.incidents[0], transcript: "x" }] };
  const parsed = parseOverlapFile(extra);
  expect(parsed).not.toHaveProperty("secret");
  expect(parsed.incidents[0]).not.toHaveProperty("transcript");
  expect(() => parseOverlapFile({ ...sample, format: "other" })).toThrow(/format/);
  expect(() => parseOverlapFile({ ...sample, incidents: [{ ...sample.incidents[0], sides: [] }] })).toThrow(/two sides/);
});

it("the committed sample is synthetic, and the page replays, filters and tabulates it", async () => {
  expect(sample.synthetic).toBe(true);
  const { container } = render(<OverlapData source="sample" />);
  expect(await screen.findByText("Sample data")).toBeTruthy();
  expect(container.querySelector(".lv")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Map" }));
  expect(container.querySelectorAll(".cx-arc")).toHaveLength(30);
  expect(screen.getByText(/The team and its numbers are invented/)).toBeTruthy();
  fireEvent.click(container.querySelector('.cx-arc:not([data-flagged])')!);
  expect(screen.getByText("The replay gave no warning")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^Leo Martin, / }));
  expect(container.querySelectorAll(".cx-arc").length).toBeLessThan(30);
  fireEvent.click(screen.getByRole("button", { name: "Table" }));
  expect(container.querySelectorAll("tbody tr").length).toBeGreaterThan(0);
});

it("masks who, what and where, and keeps the shape and times", () => {
  const file = parseOverlapFile({ ...sample, incidents: sample.incidents.map((i) => ({ ...i, note: "private note", evidence: "private quote" })) });
  const text = JSON.stringify(masked(file));
  for (const i of file.incidents) for (const secret of [i.repo, i.id + '"', ...(i.sharedFiles ?? []), ...i.sides.flatMap((s) => [s.person, s.title, s.ref + '"'])]) expect(text).not.toContain(secret);
  expect(text).not.toContain("private");
  expect(masked(file).incidents.map((i) => i.harmAt)).toEqual(file.incidents.map((i) => i.harmAt));
});

it("asks for names only when told to", async () => {
  const seen: string[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string) => (seen.push(url), Promise.resolve(new Response(JSON.stringify({ ...sample, synthetic: false }))))));
  render(<OverlapData source="real" />);
  fireEvent.click(await screen.findByRole("button", { name: "Show names" }));
  await screen.findByRole("button", { name: "Hide names" });
  await vi.waitFor(() => expect(seen).toEqual(["/__local/overlaps.json", "/__local/overlaps.json?names=1"]));
});

it("counts only warnings that came before the cost as time to act", () => {
  const i = parseOverlapFile(sample).incidents[0]!;
  expect(timeToAct({ ...i, flaggedAt: null })).toBeNull();
  expect(timeToAct({ ...i, flaggedAt: i.harmAt })).toBeNull();
  expect(timeToAct({ ...i, flaggedAt: "2026-01-01T00:00:00Z", harmAt: "2026-01-01T01:00:00Z" })).toBe(3_600_000);
});

it("says so when there is no local file, and never falls back to the sample", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 404 })));
  render(<OverlapData source="real" />);
  expect(await screen.findByText("No local data file")).toBeTruthy();
  expect(screen.queryByText(/Ana Silva/)).toBeNull();
});
