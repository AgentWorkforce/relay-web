// Demo 3: the task card keeps its layout from reading to editing to started, and confirms what you did
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { TaskCard } from "./desktop/demos/TaskCard";

const rows = () => [...document.querySelectorAll("dt")].map((x) => x.textContent);

it("keeps its rows when edited, says Saved after Done and who took it after Start", () => {
  render(<TaskCard />);
  const before = rows();
  expect(before).toEqual(["Owner", "After", "Agent"]);

  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(rows()).toEqual(before);
  const title = screen.getByRole("textbox", { name: "Title" });
  expect(title).toHaveFocus();
  fireEvent.change(title, { target: { value: "Remove the old VMs" } });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.getByText("Remove the old VMs")).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Saved");
  expect(screen.getByRole("button", { name: "Edit" })).toHaveFocus();

  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(screen.queryByRole("status")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Start with agent" }));
  expect(rows()).toEqual(before);
  expect(screen.getByText(/^Started\. .+ is working on it\.$/)).toHaveFocus();
});
