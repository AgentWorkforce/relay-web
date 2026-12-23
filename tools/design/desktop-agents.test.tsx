// The Agents page (v2): pull requests, stuck agents, starting an agent on a task nobody has, and older tasks
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { archive, startOn } from "./desktop/agents";
import { AgentsPageV2, type AgentsShow } from "./desktop/AgentsPageV2";
import { withChatSessions } from "./desktop/chats";
import { receive, resetInbox } from "./desktop/inbox";
import { desktopData } from "./desktop/model";

const sessions = withChatSessions(desktopData().sessions);
const startOnTask = vi.fn();
const openPr = vi.fn();
const page = (view: "agent" | "task" = "agent", show?: AgentsShow) =>
  render(<AgentsPageV2 sessions={sessions} view={view} setView={vi.fn()} show={show} setShow={vi.fn()} openSession={vi.fn()} openChat={vi.fn()} openInbox={vi.fn()} startOnTask={startOnTask} openPr={openPr} />);
const row = (text: string | RegExp) => screen.getAllByText(text)[0]!.closest<HTMLElement>("[role=row]")!;

beforeEach(() => {
  resetInbox();
  vi.clearAllMocks();
});

it("shows where each agent's pull request stands, and opens it", () => {
  page();
  expect(within(row("gtk-search")).getByText("Checks failing")).toBeInTheDocument();
  fireEvent.click(within(row("settings-builder")).getByText("Ready to merge"));
  expect(openPr).toHaveBeenCalledWith("relay-desktop #476");
});

it("merges the pull request once you approve the merge", () => {
  page();
  act(() => receive({ "settings-merge": { outcome: "approved", at: "09:47" } }));
  expect(within(row("settings-builder")).getByText("Merged")).toBeInTheDocument();
});

it("filters to the agents that need you, and says why one is stuck", () => {
  page("agent", "needs");
  expect(within(row("gtk-search")).getByText("The Linux build failed three times")).toBeInTheDocument();
  expect(within(row("broker-backoff")).getByText("Waiting for you")).toBeInTheDocument();
  expect(screen.queryByText("sync-tests")).toBeNull();
  expect(screen.queryByRole("radio", { name: /Archived/ })).toBeNull();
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

it.each(["agent", "task"] as const)("lists archived tasks in their own tab by %s and restores them", (view) => {
  act(() => archive(["windows", "search-docs", "asset-pages"]));
  page(view, "archived");
  expect(screen.getByRole("radio", { name: /Archived/ })).toHaveTextContent("Archived3");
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
  expect(document.activeElement).toBe(button("Archive “Add the settings search to the docs”"));
  fireEvent.click(button("Undo"));
  expect(document.activeElement).toBe(button("Start an agent on “Test the asset pages on staging”"));
  fireEvent.click(document.activeElement!);
  act(() => startOn("asset-pages", { harness: "claude", machine: "MacBook Pro" }));
  expect(document.activeElement).toBe(row("Test the asset pages on staging"));
});

it("has one tab stop per group of options, and arrow keys choose in it", () => {
  const setShow = vi.fn();
  render(<AgentsPageV2 sessions={sessions} view="agent" setView={vi.fn()} setShow={setShow} openSession={vi.fn()} openChat={vi.fn()} openInbox={vi.fn()} startOnTask={startOnTask} openPr={openPr} />);
  const group = screen.getByRole("radiogroup", { name: "Show" });
  const options = within(group).getAllByRole("radio");
  expect(options.filter((o) => o.tabIndex === 0)).toEqual([options[0]]);
  fireEvent.keyDown(options[0]!, { key: "ArrowRight" });
  expect(document.activeElement).toBe(options[1]);
  expect(setShow).toHaveBeenCalledWith("needs");
});
