import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  await click("Studio");
  fireEvent.change(await screen.findByLabelText("Group member"), { target: { value: "u1" } });
  await click("Add member");
  await waitFor(() => expect(screen.queryByLabelText("Group name")).toBeNull());
  await click("Studio");
  await click("Remove jo@example.test from group");
  await waitFor(() => expect(screen.queryByLabelText("Group name")).toBeNull());
  await click("Studio");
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
