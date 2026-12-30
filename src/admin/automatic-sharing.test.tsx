import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AutomaticSharing } from "./automatic-sharing";

const features = vi.hoisted(() => ({ session_access: true }));
vi.mock("../features/product-capabilities", () => ({
  useProductCapabilities: () => ({ status: "ready", capabilities: features }),
}));

const PATH = "/cloud/api/v1/workspaces/w1/session-audience";
let stored: string;
let refuse: Response | null;
let readsFail: boolean;
let calls: [string, string, unknown][];
beforeEach(() => {
  features.session_access = true;
  stored = "private";
  refuse = null;
  readsFail = false;
  calls = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = init.body ? JSON.parse(String(init.body)) : null;
    calls.push([init.method!, url, body]);
    if (init.method === "PATCH") {
      if (refuse) return refuse;
      stored = body.defaultAudience;
    }
    if (init.method === "GET" && readsFail) return new Response(null, { status: 502 });
    return Response.json({ teamSync: true, defaultAudience: stored });
  });
});
afterEach(() => vi.unstubAllGlobals());
const toggle = () => screen.findByRole("switch", { name: "Share new sessions with groups" });

it("lets an owner turn automatic sharing on and off, changing only the default audience", async () => {
  render(<AutomaticSharing workspaceId="w1" isOwner />);
  expect((await toggle()).getAttribute("aria-checked")).toBe("false");
  screen.getByText(/stay private until someone shares them/);
  fireEvent.click(await toggle());
  await screen.findByText(/^On\./);
  expect((await toggle()).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(await toggle());
  await screen.findByText(/stay private until someone shares them/);
  expect(calls.filter(([method]) => method === "PATCH")).toEqual([
    ["PATCH", PATH, { defaultAudience: "all_teams" }],
    ["PATCH", PATH, { defaultAudience: "private" }],
  ]);
});

it("shows an admin the setting without letting them change it", async () => {
  stored = "all_teams";
  render(<AutomaticSharing workspaceId="w1" isOwner={false} />);
  const control = await toggle();
  expect(control.getAttribute("aria-checked")).toBe("true");
  expect(control).toHaveProperty("disabled", true);
  screen.getByText(/Only an owner can change this/);
});

it("shows the saved setting and the reason when a change is refused", async () => {
  refuse = Response.json({ error: "forbidden", message: "Only owners may select all teams" }, { status: 403 });
  render(<AutomaticSharing workspaceId="w1" isOwner />);
  fireEvent.click(await toggle());
  await screen.findByText("Only owners may select all teams");
  await waitFor(() => expect(calls.filter(([method]) => method === "GET")).toHaveLength(2));
  expect((await toggle()).getAttribute("aria-checked")).toBe("false");
});

it("never shows the old value when it cannot be read back after a change", async () => {
  render(<AutomaticSharing workspaceId="w1" isOwner />);
  const control = await toggle();
  readsFail = true;
  fireEvent.click(control);
  await screen.findByText(/Could not load this setting/);
  expect(screen.queryByRole("switch")).toBeNull();
  expect(screen.queryByText(/^Off\./)).toBeNull();
  readsFail = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await screen.findByText(/^On\./);
});

it("does not call another setting private", async () => {
  stored = "workspace";
  render(<AutomaticSharing workspaceId="w1" isOwner />);
  await screen.findByText(/shared with the whole workspace/);
});

it("stays hidden where sessions have no access lists", () => {
  features.session_access = false;
  const { container } = render(<AutomaticSharing workspaceId="w1" isOwner />);
  expect(container.innerHTML).toBe("");
  expect(calls).toEqual([]);
});
