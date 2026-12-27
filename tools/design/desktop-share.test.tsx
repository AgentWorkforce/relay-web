// Demo 4: the share sheet's people field, and renaming a session in the title bar
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ShareButton, sharing } from "./desktop/demos/sharing";
import { desktopData } from "./desktop/model";
import { TitleEditor } from "./desktop/SessionView";

beforeEach(() => sharing.reset());

it("opens the teammates on a click, not when the sheet opens, and sends to the picked one", () => {
  render(<ShareButton notify={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Share" }));
  const field = screen.getByRole("combobox", { name: "Add people" });
  expect(field).not.toHaveFocus();
  expect(screen.getByRole("dialog")).toHaveFocus();
  expect(screen.queryByRole("listbox")).toBeNull();
  fireEvent.mouseDown(field);
  expect(field).toHaveFocus();
  const people = screen.getAllByRole("option");
  expect(people.length).toBeGreaterThan(3);
  fireEvent.mouseDown(people[0]!);
  expect(screen.getAllByRole("option")).toHaveLength(people.length - 1);
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  expect(screen.getByRole("status")).toHaveTextContent("Sent to Leo Brandt");
});

it("renames with check or ×, and an empty title goes back to the generated one", () => {
  const s = desktopData().sessions.find((x) => x.owner === "Ana Silva")!;
  const update = vi.fn();
  render(<TitleEditor s={s} update={update} />);
  const rename = () => fireEvent.click(screen.getByRole("button", { name: /^Rename/ }));
  rename();
  expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Done", "Cancel"]);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(update).not.toHaveBeenCalled();
  rename();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: " " } });
  fireEvent.submit(screen.getByRole("textbox"));
  expect(update).toHaveBeenCalledWith([s.id], { title: s.item.title });
});
