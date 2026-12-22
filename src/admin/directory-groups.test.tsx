import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DirectoryGroups } from "./directory-groups";

afterEach(() => vi.unstubAllGlobals());

it("manages one workspace group by stable ID and refreshes membership after each write", async () => {
  const base = "/cloud/api/v1/workspaces/w1/directory/groups";
  const writes: unknown[] = [];
  let name = "";
  let included = false;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (init.method === "GET") {
      if (url === base) return Response.json({ groups: name ? [{ id: "g1", display_name: name }] : [] });
      expect(url).toBe(base + "/g1/members");
      return Response.json({ members: included ? [{ user_id: "u1" }] : [] });
    }
    const body = JSON.parse(String(init.body));
    writes.push([init.method, url, body]);
    if (url.includes("/members")) included = init.method === "POST";
    else name = body.display_name ?? "";
    return new Response(null, { status: 204 });
  });
  render(<DirectoryGroups workspaceId="w1" members={[
    { userId: "u1", name: "Jo", email: "jo@example.test", joinedAt: null, role: "member" },
  ]} />);
  const click = async (label: string) => {
    const button = await screen.findByRole("button", { name: label });
    fireEvent.click(button);
  };
  fireEvent.change(await screen.findByLabelText("New group name"), { target: { value: "Design" } });
  await click("Create group");
  await click("Design");
  fireEvent.change(await screen.findByLabelText("Group name"), { target: { value: "Studio" } });
  await click("Rename");
  await screen.findByText("Studio");
  fireEvent.change(await screen.findByLabelText("Group member"), { target: { value: "u1" } });
  await click("Add member");
  await click("Remove jo@example.test from group");
  await screen.findByLabelText("Group member");
  await click("Delete group");
  await click("Confirm deletion");
  await screen.findByText("No directory groups yet.");
  expect(writes).toEqual([
    ["POST", base, { display_name: "Design" }],
    ["PATCH", base + "/g1", { display_name: "Studio" }],
    ["POST", base + "/g1/members", { user_id: "u1" }],
    ["DELETE", base + "/g1/members/u1", {}],
    ["DELETE", base + "/g1", {}],
  ]);
});

it("reads saved membership back after a publication failure without repeating the write", async () => {
  let writes = 0;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (init.method === "POST") {
      writes++;
      return Response.json({ error: "directory_publish_failed" }, { status: 503 });
    }
    if (url.endsWith("/members")) return Response.json({ members: writes ? [{ user_id: "u1" }] : [] });
    return Response.json({ groups: [{ id: "g1", display_name: null }] });
  });
  render(<DirectoryGroups workspaceId="w1" members={[
    { userId: "u1", name: "Jo", email: "jo@example.test", joinedAt: null, role: "member" },
  ]} />);
  fireEvent.click(await screen.findByText("g1"));
  fireEvent.change(await screen.findByLabelText("Group member"), { target: { value: "u1" } });
  fireEvent.click(screen.getByText("Add member"));
  await screen.findByText(/Change saved/);
  await screen.findByLabelText("Remove jo@example.test from group");
  expect(writes).toBe(1);
});

it("does not offer guests as group members and explains a refused member", async () => {
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (init.method === "POST") return Response.json({ error: "member_not_found", message: "Every user_id must be a member of this workspace organization" }, { status: 404 });
    if (url.endsWith("/members")) return Response.json({ members: [] });
    return Response.json({ groups: [{ id: "g1", display_name: "Design" }] });
  });
  render(<DirectoryGroups workspaceId="w1" members={[
    { userId: "u1", name: "Jo", email: "jo@example.test", joinedAt: null, role: "member" },
    { userId: "u2", name: "Gus", email: "guest@example.test", joinedAt: null, role: "guest" },
  ]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Design" }));
  const picker = await screen.findByLabelText("Group member");
  expect(screen.getByRole("option", { name: "jo@example.test" })).toBeTruthy();
  expect(screen.queryByRole("option", { name: "guest@example.test" })).toBeNull();
  fireEvent.change(picker, { target: { value: "u1" } });
  fireEvent.click(screen.getByRole("button", { name: "Add member" }));
  await screen.findByText(/Only workspace members can join a group/);
});
