import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OverlapData } from "../operator2/OverlapData";
import { parseOverlapFile } from "./contract";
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

it("the committed sample is synthetic, and every view renders it", async () => {
  expect(sample.synthetic).toBe(true);
  render(<OverlapData source="sample" />);
  expect(await screen.findByText("Synthetic sample", { selector: "b" })).toBeTruthy();
  for (const [view, text] of [["Pairs", "Ana Silva & Leo Martin"], ["Rework", "northstar/app"], ["Timeline", "webhooks"], ["Detection", "ranker"]] as const) {
    fireEvent.click(screen.getByRole("button", { name: view }));
    expect(screen.getAllByText(text).length).toBeGreaterThan(0);
  }
});

it("says so when there is no local file, and never falls back to the sample", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 404 })));
  render(<OverlapData source="real" />);
  expect(await screen.findByText("No local data file")).toBeTruthy();
  expect(screen.queryByText(/Ana Silva/)).toBeNull();
});
