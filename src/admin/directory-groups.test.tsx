import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DirectoryGroups } from "./directory-groups";
import { MembersSection } from "./members";
import { adminApi } from "./api";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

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

it.each(["Create group", "Rename"])("keeps the typed name after a %s conflict", async action => {
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (init.method !== "GET") return Response.json({ error: "name_in_use" }, { status: 409 });
    return Response.json(url.endsWith("/members") ? { members: [] } :
      { groups: [{ id: "g1", display_name: "Design" }] });
  });
  render(<DirectoryGroups workspaceId="w1" members={[]} />);
  if (action === "Rename") fireEvent.click(await screen.findByText("Design"));
  const label = action === "Rename" ? "Group name" : "New group name";
  fireEvent.change(await screen.findByLabelText(label), { target: { value: "Studio" } });
  fireEvent.click(screen.getByRole("button", { name: action }));
  await screen.findByText(/Names must be unique regardless of case/);
  expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe("Studio");
});

it("keeps directory management out of Members when canManage is false", async () => {
  vi.spyOn(adminApi, "members").mockResolvedValue([]);
  vi.spyOn(adminApi, "signInMethods").mockRejectedValue(new Error("Unavailable"));
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  render(<MembersSection workspaceId="w1" organizationId="o1" organizationName="Studio"
    viewerRole="member" currentUserId="u1" canManage={false} onChanged={() => {}} />);
  await screen.findByText(/No active members found/);
  expect(screen.queryByRole("region", { name: "Directory groups" })).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("clears selection after deletion even if the next list still contains the retired ID", async () => {
  let deleted = false;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (init.method === "DELETE") {
      deleted = true;
      return new Response(null, { status: 204 });
    }
    return Response.json(url.endsWith("/members") ? { members: [] } :
      { groups: [{ id: "g1", display_name: deleted ? "Stale entry" : "Design" }] });
  });
  render(<DirectoryGroups workspaceId="w1" members={[]} />);
  for (const name of ["Design", "Delete group", "Confirm deletion"]) {
    fireEvent.click(await screen.findByRole("button", { name }));
  }
  expect((await screen.findByRole("button", { name: "Stale entry" })).getAttribute("aria-expanded")).toBe("false");
});

it("refreshes groups and membership after a lost response without replaying or clearing typed names", async () => {
  let writes = 0;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (init.method !== "GET") {
      writes++;
      throw new TypeError("Response lost");
    }
    if (url.endsWith("/members")) return Response.json({ members: writes ? [{ user_id: "u1" }] : [] });
    return Response.json({ groups: [{ id: "g1", display_name: writes ? "Updated" : "Design" }] });
  });
  render(<DirectoryGroups workspaceId="w1" members={[
    { userId: "u1", name: "Jo", email: "jo@example.test", joinedAt: null, role: "member" },
  ]} />);
  fireEvent.click(await screen.findByText("Design"));
  fireEvent.change(await screen.findByLabelText("New group name"), { target: { value: "Draft" } });
  fireEvent.change(screen.getByLabelText("Group name"), { target: { value: "Studio" } });
  fireEvent.change(await screen.findByLabelText("Group member"), { target: { value: "u1" } });
  fireEvent.click(screen.getByText("Add member"));
  fireEvent.click(await screen.findByRole("button", { name: "Refresh directory" }));
  await screen.findByText("Updated");
  await screen.findByLabelText("Remove jo@example.test from group");
  expect((screen.getByLabelText("New group name") as HTMLInputElement).value).toBe("Draft");
  expect((screen.getByLabelText("Group name") as HTMLInputElement).value).toBe("Studio");
  expect(writes).toBe(1);
});
