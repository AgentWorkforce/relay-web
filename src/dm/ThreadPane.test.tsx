import { AgentDm, agentDmRoute } from "./AgentDm";
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Roots, ThreadPane } from "./ThreadPane";

const parent = { id: "a", sender: "Agent", text: "Root", root: null, count: 1 };
const reply = { ...parent, id: "b", root: "a", text: "Child" };
it("shows only roots and opens the counted thread by message ID", () => {
  const open = vi.fn();
  render(<Roots messages={[parent, reply]} open={open} />);
  expect(screen.queryByText("Child")).toBeNull();
  fireEvent.click(screen.getByText("1 reply"));
  expect(open).toHaveBeenCalledWith("a");
});
it("isolates replies and preserves an unconfirmed draft without replay", async () => {
  const send = vi.fn().mockRejectedValue(new Error());
  render(<ThreadPane parent={parent} replies={[reply, {...reply, root:"other", text:"Other"}]} close={vi.fn()} send={send} />);
  expect(screen.queryByText("Other")).toBeNull();
  fireEvent.change(screen.getByRole("textbox"), {target:{value:"Hello"}});
  fireEvent.click(screen.getByText("Send reply"));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByText("Send reply"));
  expect(send).toHaveBeenCalledExactlyOnceWith("a", "Hello");
  expect(screen.getByDisplayValue("Hello")).toBeTruthy();
});

it("requires a workspace and a single peer in the DM link", () => {
  expect(agentDmRoute("#/dm/team/skip")).toEqual({ workspace: "team", peer: "skip" });
  for (const hash of ["#/dm/skip", "#/dm/team/%", "#/dm/team/a%2Fb", "#/dm/team/../other"]) {
    expect(agentDmRoute(hash)).toBeNull();
  }
});

it.each(["skip", "layered-control"])("pins replies to the selected %s root and drops drafts across workspaces", async peer => {
  const send = vi.fn().mockResolvedValue(undefined);
  const messages = [{ ...parent, sender: peer }, reply];
  const view = (workspace: string) => <AgentDm {...{ peer, workspace, messages, send }} />;
  const { rerender } = render(view("team"));
  fireEvent.click(screen.getByText("1 reply"));
  expect(screen.getByText("Child")).toBeTruthy();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Private draft" } });
  rerender(view("other"));
  expect(screen.queryByRole("textbox")).toBeNull();
  fireEvent.click(screen.getByText("1 reply"));
  expect(screen.queryByDisplayValue("Private draft")).toBeNull();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Reply" } });
  fireEvent.click(screen.getByText("Send reply"));
  await screen.findByDisplayValue("");
  expect(send).toHaveBeenCalledExactlyOnceWith("a", "a", "Reply");
});
