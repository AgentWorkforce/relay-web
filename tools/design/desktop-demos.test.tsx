// The demo rail left of the window, and the demos' agent on every page (the demos are on by default)
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { AgentsPageV2 } from "./desktop/AgentsPageV2";
import { withChatSessions } from "./desktop/chats";
import { DemoRail } from "./desktop/demos/DemoRail";
import { sharing } from "./desktop/demos/sharing";
import { isOpen, REQUESTS, resetInbox, useInbox } from "./desktop/inbox";
import { desktopData } from "./desktop/model";

const nav = { openInbox: vi.fn(), openSession: vi.fn(), openList: vi.fn(), openRoom: vi.fn(), askAbove: vi.fn() };
function Waiting() {
  const s = useInbox();
  return <output>{REQUESTS.filter((r) => isOpen(s, r.id)).map((r) => r.id).join(" ")}</output>;
}
const rail = () => render(<><DemoRail {...nav} /><Waiting /></>);
const waiting = () => document.querySelector("output")!.textContent;
const open = (n: number) => fireEvent.click(screen.getByRole("button", { name: new RegExp(`^Demo ${n}:`) }));

beforeEach(() => {
  vi.clearAllMocks();
  resetInbox();
  sharing.reset();
});

it("slides out one demo's steps at a time, each with its device", () => {
  rail();
  open(1);
  expect(within(screen.getByRole("region", { name: "Approvals from anywhere" })).getByRole("link", { name: /Step 1 Mobile/ })).toHaveAttribute("target", "_blank");
  open(5);
  expect(screen.queryByRole("region", { name: "Approvals from anywhere" })).toBeNull();
  expect(screen.getByText("Not designed yet.")).toBeInTheDocument();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByText("Not designed yet.")).toBeNull();
});

it("plays any step of the approvals from any state", () => {
  vi.useFakeTimers();
  rail();
  open(1);
  fireEvent.click(screen.getByRole("button", { name: /Step 4 Desktop/ }));
  expect(waiting()).toBe("");
  act(() => vi.advanceTimersByTime(2000));
  expect(waiting()).toBe("demo-dns-again");
  fireEvent.click(screen.getByRole("button", { name: /Step 2 Desktop/ }));
  expect(waiting()).toBe("demo-terraform demo-role demo-dns demo-retry");
  expect(nav.openInbox).toHaveBeenLastCalledWith("demo-dns");
  vi.useRealTimers();
});

it("jumps to the end of the sharing demo and back", () => {
  rail();
  open(4);
  fireEvent.click(screen.getByRole("button", { name: /Step 5 Desktop/ }));
  expect(nav.openRoom).toHaveBeenCalled();
  expect(waiting()).toBe("");
  expect(screen.getByRole("button", { name: /Step 5 Desktop/ })).toHaveAttribute("aria-current", "step");
  fireEvent.click(screen.getByRole("button", { name: /Step 1 Desktop/ }));
  expect(nav.openSession).toHaveBeenCalled();
});

it("has the agent that waits in the Inbox on the Agents page too", () => {
  sharing.reset();
  resetInbox();
  render(<AgentsPageV2 sessions={withChatSessions(desktopData().sessions)} view="agent" setView={vi.fn()} setShow={vi.fn()} openSession={vi.fn()} openChat={vi.fn()} openInbox={vi.fn()} startOnTask={vi.fn()} openPr={vi.fn()} />);
  const row = screen.getAllByText("infra-staging")[0]!.closest<HTMLElement>("[role=row]")!;
  expect(within(row).getByText(/Waiting for you/)).toBeInTheDocument();
  expect(within(row).getByText("Bring up the staging cluster on EKS")).toBeInTheDocument();
});
