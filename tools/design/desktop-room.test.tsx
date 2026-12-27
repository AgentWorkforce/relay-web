// The Connect room's one question is decided right in the room; what follows fits the decision.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ConnectRoom, sharing, useSharingDemo } from "./desktop/demos/sharing";

const none = () => {};
function Room() {
  useSharingDemo({ openSession: none, openList: none, openRoom: none });
  return <ConnectRoom openInbox={none} />;
}
beforeEach(() => {
  vi.useFakeTimers();
  Element.prototype.scrollIntoView = vi.fn();
  sharing.to("room");
  render(<Room />);
  act(() => void vi.advanceTimersByTime(9000));
});
afterEach(() => {
  cleanup();
  sharing.reset();
  vi.useRealTimers();
});
const wait = () => {
  for (let i = 0; i < 8; i++) act(() => void vi.advanceTimersByTime(3000));
};

it("approves in the room: the events are replayed", () => {
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
  wait();
  expect(screen.getByText("Approved by Ana Silva")).toBeTruthy();
  expect(screen.getByText("Replayed 214 events, 0 errors.")).toBeTruthy();
});

it("declines in the room: nothing is replayed", () => {
  fireEvent.click(screen.getByRole("button", { name: "Decline" }));
  wait();
  expect(screen.getByText("Declined by Ana Silva")).toBeTruthy();
  expect(screen.queryByText("Replayed 214 events, 0 errors.")).toBeNull();
  expect(screen.getByText(/We won't replay/)).toBeTruthy();
});

it("takes a decision back: the question waits again", () => {
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  wait();
  expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
});
