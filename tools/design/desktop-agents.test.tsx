// The Agents page (v2): pull requests, stuck agents, starting an agent on a task nobody has, and older tasks
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { archive, startOn, withParents } from "./desktop/agents";
import { AgentsPageV2, type AgentsShow } from "./desktop/AgentsPageV2";
import { DIRECT_CHATS, GROUPS, withChatSessions } from "./desktop/chats";
import { spansOf } from "./desktop/lanes";
import { receive, resetInbox } from "./desktop/inbox";
import { desktopData } from "./desktop/model";

const sessions = withChatSessions(desktopData().sessions);
const startOnTask = vi.fn();
const openPr = vi.fn();
const setView = vi.fn();
const page = (view: "agent" | "task" | "timeline" = "agent", show?: AgentsShow) =>
  render(<AgentsPageV2 sessions={sessions} view={view} setView={setView} show={show} setShow={vi.fn()} openSession={vi.fn()} openChat={vi.fn()} openInbox={vi.fn()} startOnTask={startOnTask} openPr={openPr} />);
const row = (text: string | RegExp) => screen.getAllByText(text)[0]!.closest<HTMLElement>("[role=row]")!;

beforeEach(() => {
  resetInbox();
  vi.clearAllMocks();
});

it("shows where each agent's pull request stands, and opens it", () => {
  page();
  expect(within(row("gtk-search")).getByText("Checks failing")).toBeInTheDocument();
  fireEvent.click(within(row("settings-builder")).getByText("Open"));
  expect(openPr).toHaveBeenCalledWith("relay-desktop #476");
});

it("merges the pull request once you approve the merge", () => {
  page();
  act(() => receive({ "settings-merge": { outcome: "approved", at: "09:47" } }));
  expect(within(row("settings-builder")).getByText("Merged")).toBeInTheDocument();
});

it("filters to what needs you, with a launch that failed to try again", () => {
  page("agent", "needs");
  expect(within(row("gtk-search")).getByText("Stuck")).toBeInTheDocument();
  expect(within(row("Check the upload retry on Windows")).getByText("Launch failed")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Try again to start an agent on “Check the upload retry/ }));
  expect(startOnTask).toHaveBeenCalledWith({ id: "windows", task: "Check the upload retry on Windows", project: "relay-desktop" });
  expect(within(row("broker-backoff")).getByText("Waiting for you")).toBeInTheDocument();
  expect(screen.queryByText("sync-tests")).toBeNull();
  expect(screen.getByRole("button", { name: /Needs you/ })).toHaveAttribute("aria-pressed", "true");
  // Nothing archived yet, so there's nothing to filter to
  fireEvent.click(screen.getByRole("button", { name: "Filter" }));
  const menu = screen.getByRole("menu", { hidden: true });
  expect(within(menu).getByText("Not started")).toBeInTheDocument();
  expect(within(menu).queryByText("Archived")).toBeNull();
});

it("starts an agent on a task, which then is no longer open", () => {
  page();
  fireEvent.click(screen.getByRole("button", { name: /Start an agent on “Write up the new cache headers”/ }));
  expect(startOnTask).toHaveBeenCalledWith({ id: "edge-docs", task: "Write up the new cache headers", project: "cloud" });
  act(() => startOn("edge-docs", { harness: "claude", machine: "MacBook Pro" }));
  expect(within(row("Write up the new cache headers")).getByText("Starting")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Start an agent on “Write up the new cache headers”/ })).toBeNull();
});

it.each(["agent", "task"] as const)("lists the newest open tasks by %s, archives the older ones and takes it back", (view) => {
  page(view);
  const open = () => screen.queryAllByRole("button", { name: /Start an agent on/ }).length;
  const before = open();
  fireEvent.click(screen.getByRole("button", { name: /Show \d+ more/ }));
  expect(open()).toBeGreaterThan(before);
  fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
  expect(open()).toBe(before);
  fireEvent.click(screen.getByRole("button", { name: "Archive them" }));
  expect(screen.queryByRole("button", { name: /Show \d+ more/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(screen.getByRole("button", { name: /Show \d+ more/ })).toBeInTheDocument();
});

it.each(["agent", "task"] as const)("lists archived tasks behind the filter by %s and restores them", (view) => {
  act(() => archive(["windows", "search-docs", "asset-pages"]));
  page(view, "archived");
  expect(screen.getByRole("button", { name: "Filter: Archived" })).toBeInTheDocument();
  expect(screen.queryByText("broker-backoff")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Restore “Check the upload retry on Windows”" }));
  expect(screen.queryByText("Check the upload retry on Windows")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Restore all 2" }));
  expect(screen.getByText(/Nothing is archived/)).toBeInTheDocument();
});

it("walks the rows with the arrow keys, and folds a lead", () => {
  page();
  const first = screen.getByRole("button", { name: "fix-tests" });
  first.focus();
  fireEvent.keyDown(first, { key: "ArrowDown" });
  expect(document.activeElement).toHaveTextContent("broker-backoff");
  fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: "ArrowLeft" });
  expect(screen.getByRole("button", { name: "Unfold fix-tests" })).toHaveAttribute("aria-expanded", "false");
  fireEvent.keyDown(first, { key: "ArrowDown" });
  expect(document.activeElement).toHaveTextContent("edge-builder");
});

it("keeps the focus nearby after archiving, undoing and starting an agent", () => {
  page();
  const button = (name: string | RegExp) => screen.getByRole("button", { name });
  button("Archive “Test the asset pages on staging”").focus();
  fireEvent.click(document.activeElement!);
  expect(document.activeElement).toBe(button("Archive “Measure the cache hit rate on staging”"));
  fireEvent.click(button("Undo"));
  expect(document.activeElement).toBe(button("Start an agent on “Test the asset pages on staging”"));
  fireEvent.click(document.activeElement!);
  act(() => startOn("asset-pages", { harness: "claude", machine: "MacBook Pro" }));
  expect(document.activeElement).toBe(row("Test the asset pages on staging"));
});

it.each(["agent", "task", "timeline"] as const)("has the same bar by %s: views, what needs you, the filter", (view) => {
  const setShow = vi.fn();
  render(<AgentsPageV2 sessions={sessions} view={view} setView={setView} setShow={setShow} openSession={vi.fn()} openChat={vi.fn()} openInbox={vi.fn()} startOnTask={startOnTask} openPr={openPr} />);
  const options = within(screen.getByRole("radiogroup", { name: "View" })).getAllByRole("radio");
  expect(options.map((o) => o.textContent)).toEqual(["By agent", "By task", "Timeline"]);
  expect(options.filter((o) => o.tabIndex === 0)).toEqual(options.filter((o) => o.getAttribute("aria-checked") === "true"));
  fireEvent.keyDown(options[0]!, { key: "ArrowRight" });
  expect(document.activeElement).toBe(options[1]);
  expect(setView).toHaveBeenCalledWith("task");
  fireEvent.click(screen.getByRole("button", { name: /Needs you/ }));
  expect(setShow).toHaveBeenCalledWith("needs");
  fireEvent.click(screen.getByRole("button", { name: "Filter" }));
  fireEvent.click(within(screen.getByRole("menu", { hidden: true })).getByText("Not started"));
  expect(setShow).toHaveBeenCalledWith("open");
});

it("groups tasks without a known lead, and says when their age is unknown", () => {
  page();
  const group = screen.getByRole("button", { name: "Fold No orchestrator" }).closest<HTMLElement>("[role=rowgroup]")!;
  expect(within(group).getByText("Draft the release notes for 2026.12.23")).toBeInTheDocument();
  expect(within(row("Remove the old feature flags")).getByText("unknown")).toBeInTheDocument();
});

it("falls back to this computer's agents: one started elsewhere has no orchestrator, and no open tasks", () => {
  const reload = vi.fn();
  render(<AgentsPageV2 sessions={sessions} view="agent" setView={vi.fn()} setShow={vi.fn()} openSession={vi.fn()} openChat={vi.fn()} openInbox={vi.fn()} startOnTask={startOnTask} openPr={openPr} tree="local" reload={reload} />);
  const group = screen.getByRole("button", { name: "Fold No orchestrator" }).closest<HTMLElement>("[role=rowgroup]")!;
  expect(within(group).getByText("gtk-search")).toBeInTheDocument();
  expect(screen.queryByText("settings-builder")).toBeNull();
  expect(screen.queryByRole("button", { name: /Start an agent on/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(reload).toHaveBeenCalled();
});

it.each([["unavailable", true], ["denied", false]] as const)("shows no list or filters when it is %s", (tree, retry) => {
  render(<AgentsPageV2 sessions={sessions} view="agent" setView={vi.fn()} setShow={vi.fn()} openSession={vi.fn()} openChat={vi.fn()} openInbox={vi.fn()} startOnTask={startOnTask} openPr={openPr} tree={tree} />);
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByRole("radio")).toBeNull();
  expect(!!screen.queryByRole("button", { name: "Try again" })).toBe(retry);
});

it("keeps the agents above a match deep in the tree, marked as context", () => {
  const rows = [{ k: "a", depth: 0 }, { k: "b", depth: 1 }, { k: "c", depth: 1 }, { k: "d", depth: 2 }, { k: "e", depth: 0 }];
  expect(withParents(rows, (r) => r.k === "d")).toEqual([{ k: "a", depth: 0, context: true }, { k: "c", depth: 1, context: true }, { k: "d", depth: 2 }]);
});

it("asks for you on a dropped task, but only tags one that is late", () => {
  page("agent", "needs");
  const dropped = row("Measure the cache hit rate on staging");
  expect(within(dropped).getByText("Dropped")).toBeInTheDocument();
  expect(within(dropped).getByRole("button", { name: /Start an agent on/ })).toBeInTheDocument();
  expect(screen.queryByText("Overdue")).toBeNull();
});

it("tags a task that is late", () => {
  page();
  expect(within(row("sync-tests")).getByText("Overdue")).toBeInTheDocument();
  expect(within(row("sync-tests")).getByText("At work")).toBeInTheDocument();
});

it("shows each agent on the timeline, with since when it waits", () => {
  page("timeline");
  expect(within(row("broker-backoff")).getByLabelText(/Worked 08:30 to 08:49, waiting for you since 08:49/)).toBeInTheDocument();
  expect(within(row("gtk-search")).getByLabelText(/stuck since 09:04/)).toBeInTheDocument();
  expect(within(row("broker-backoff")).getByText("Waiting 57m")).toBeInTheDocument();
  expect(within(row("gtk-search")).getByText("Stuck 42m")).toBeInTheDocument();
  expect(screen.getByLabelText(/Check the upload retry on Windows. Launch failed at 09:22/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "14 not started" }));
  expect(setView).toHaveBeenCalledWith("agent", "open");
});

it("says where the tasks without a time are", () => {
  page("timeline", "open");
  fireEvent.click(screen.getByRole("button", { name: "Show them by agent" }));
  expect(setView).toHaveBeenLastCalledWith("agent");
});

it("keeps every lane in order, and starts no agent before the one that started it", () => {
  const all = [...DIRECT_CHATS, ...GROUPS.flatMap((g) => g.chats)];
  for (const c of all) {
    const spans = spansOf(c, c.presence === "ended" ? undefined : c.presence);
    expect(spans.length, c.agent).toBeGreaterThan(0);
    spans.forEach((s, i) => {
      expect(s.from, c.agent).toBeGreaterThanOrEqual(s.to);
      if (i) expect(s.from, c.agent).toBe(spans[i - 1]!.to);
    });
    const by = all.find((x) => x.agent === c.spawnedBy);
    if (by) expect(spansOf(by)[0]!.from, c.agent).toBeGreaterThanOrEqual(spans[0]!.from);
  }
});
