import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FLASH_NOTICE_MS, FlashNotice, setFlashNotice } from "./flash-notice";

afterEach(() => {
  vi.useRealTimers();
  window.sessionStorage.clear();
});

it("shows a notice left by the previous page once, then dismisses it", () => {
  vi.useFakeTimers();
  setFlashNotice("Session deleted.");
  const first = render(<FlashNotice />);
  expect(screen.getByRole("status").textContent).toBe("Session deleted.");
  // Read once: the next page load shows nothing.
  expect(window.sessionStorage.getItem("agentrelay-flash-notice")).toBeNull();
  act(() => vi.advanceTimersByTime(FLASH_NOTICE_MS));
  expect(screen.queryByRole("status")).toBeNull();
  first.unmount();
  render(<FlashNotice />);
  expect(screen.queryByRole("status")).toBeNull();
});

it("can be dismissed", () => {
  setFlashNotice("Session deleted.");
  render(<FlashNotice />);
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByRole("status")).toBeNull();
});
