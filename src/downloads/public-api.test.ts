import { afterEach, expect, it, vi } from "vitest";
import {
  fetchPublicReleases,
  kindFromName,
  PUBLIC_RELEASES_PATH,
  PublicDownloadsUnavailable,
  siteDownloadHref,
  toPublicReleases,
} from "./public-api";

afterEach(() => {
  vi.unstubAllGlobals();
  delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
});

const asset = (
  id: string,
  name: string,
  platform: string,
  arch: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  name,
  platform,
  arch,
  size: 1,
  sha256: "a".repeat(64),
  download_path: `/api/v1/desktop/site-downloads/site/assets/${id}`,
  ...extra,
});

it("names installer kinds from the file name when the asset has none", () => {
  expect(kindFromName("A.dmg")).toBe("image");
  expect(kindFromName("A-Setup.exe")).toBe("setup");
  expect(kindFromName("a.zip")).toBe("zip");
  expect(kindFromName("a_amd64.deb")).toBe("deb");
  expect(kindFromName("a-x64.tar.gz")).toBe("tarball");
  expect(kindFromName("notes.txt")).toBe("other");
});

it("maps relaycontrol's download_path under the API base and drops anything else", () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { apiBasePath: "/cloud/api" };
  expect(siteDownloadHref("/api/v1/desktop/site-downloads/site/assets/a1")).toBe(
    "/cloud/api/v1/desktop/site-downloads/site/assets/a1",
  );
  for (const bad of [
    "https://evil.example/api/v1/desktop/site-downloads/site/assets/a1",
    "//evil.example/api/v1/desktop/site-downloads/x",
    "javascript:alert(1)",
    "/api/v1/desktop/feed/assets/a1",
    "/api/v1/desktop/site-downloads/../../auth/whoami",
    "/api/v1/desktop/site-downloads/site/assets/a1?x=1",
  ])
    expect(siteDownloadHref(bad)).toBeNull();
});

it("uses the API's kind, normalizes platforms and CPUs, and puts stable before beta", () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { apiBasePath: "/cloud/api" };
  const releases = toPublicReleases({
    profiles: [
      {
        id: "site",
        asset_prefix: "Agent Relay",
        channels: {
          beta: { version: "2", published_at: "2026-12-20T00:00:00Z", assets: [asset("b1", "b.dmg", "darwin", "aarch64")] },
          stable: {
            version: "1",
            published_at: "2026-12-19T00:00:00Z",
            assets: [
              asset("a1", "a.dmg", "macOS", "arm64", { kind: "image", os_floor: 13 }),
              asset("a2", "a.deb", "linux", "x86_64"),
              asset("a3", "evil.exe", "win32", "x64", { download_path: "https://evil.example/evil.exe" }),
            ],
          },
        },
      },
      { id: "empty", channels: { stable: null, beta: null } },
    ],
  });
  expect(releases.map((release) => release.channel)).toEqual(["stable", "beta"]);
  expect(releases[0]!.manifest.assets.map((a) => [a.id, a.platform, a.arch, a.kind, a.os_floor])).toEqual([
    ["a1", "macOS", "arm64", "image", 13],
    ["a2", "Linux", "x64", "deb", undefined],
  ]);
  expect(releases[0]!.urls.get("a1")).toBe("/cloud/api/v1/desktop/site-downloads/site/assets/a1");
  expect(releases[1]!.manifest.assets[0]).toMatchObject({ platform: "macOS", arch: "arm64", kind: "image" });
});

it("reads the anonymous endpoint under the configured API base without the cookie", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { apiBasePath: "/api-base/" };
  const fetch = vi.fn(async () => new Response(JSON.stringify({ profiles: [] })));
  vi.stubGlobal("fetch", fetch);
  expect(PUBLIC_RELEASES_PATH).toBe("/v1/desktop/site-downloads");
  await expect(fetchPublicReleases()).resolves.toEqual([]);
  expect(fetch).toHaveBeenCalledWith(`/api-base${PUBLIC_RELEASES_PATH}`, expect.objectContaining({ credentials: "omit" }));
});

it.each([
  ["the feed being off (404)", () => new Response("{}", { status: 404 })],
  ["a rate limit (429)", () => new Response("{}", { status: 429 })],
  ["a malformed answer", () => new Response(JSON.stringify({ profiles: "nope" }))],
  ["a network failure", () => Promise.reject(new TypeError("offline"))],
])("treats %s as unavailable", async (_label, answer) => {
  vi.stubGlobal("fetch", vi.fn(answer));
  await expect(fetchPublicReleases()).rejects.toBeInstanceOf(PublicDownloadsUnavailable);
});
