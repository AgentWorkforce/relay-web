// Inbox and Chats in a narrow window: the list or what you picked, one at a time
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ChatsPage } from "./desktop/ChatsPage";
import { REQUESTS, resetInbox, useInbox } from "./desktop/inbox";
import { InboxPage } from "./desktop/InboxPage";
import { desktopData } from "./desktop/model";

const width = (w: number) => vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(w);
const mode = () => document.querySelector(".dk-ib")!.getAttribute("data-one");
beforeEach(() => {
  resetInbox();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => vi.restoreAllMocks());

function Chats() {
  const [chat, setChat] = useState<string | undefined>();
  return <ChatsPage sessions={desktopData().sessions} selected={chat} select={setChat} openInbox={vi.fn()} openSession={vi.fn()} />;
}
function Inbox() {
  const [id, setId] = useState<string | undefined>();
  const s = useInbox();
  return (
    <>
      <output>{Object.keys(s.decisions).length}</output>
      <InboxPage sessions={desktopData().sessions} selected={id} select={setId} openSession={vi.fn()} />
    </>
  );
}

it("opens a chat from the list, and leads back to it", () => {
  width(780);
  render(<Chats />);
  expect(mode()).toBe("list");
  fireEvent.click(document.querySelector<HTMLElement>('[data-pick^="p:"]')!);
  expect(mode()).toBe("detail");
  const back = screen.getByRole("button", { name: "Back to Chats" });
  expect(document.activeElement).toBe(back);
  fireEvent.click(back);
  expect(mode()).toBe("list");
});

it("decides nothing by key while only the list shows", () => {
  width(780);
  render(<Inbox />);
  const before = document.querySelector("output")!.textContent;
  expect(mode()).toBe("list");
  fireEvent.keyDown(window, { key: "a" });
  fireEvent.keyDown(window, { key: "d" });
  expect(document.querySelector("output")!.textContent).toBe(before);
  fireEvent.click(document.querySelector<HTMLElement>(`[data-pick="${REQUESTS[0]!.id}"]`)!);
  expect(mode()).toBe("detail");
  fireEvent.click(screen.getByRole("button", { name: "Back to Inbox" }));
  expect(mode()).toBe("list");
});

it("shows both side by side when there's room", () => {
  width(1200);
  render(<Chats />);
  expect(mode()).toBeNull();
  expect(screen.queryByRole("button", { name: "Back to Chats" })).toBeNull();
});
