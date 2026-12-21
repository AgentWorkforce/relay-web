import { afterEach, expect, it, vi } from "vitest";
import {
  fetchPublicReleases,
  kindFromName,
  PUBLIC_RELEASES_PATH,
  PublicDownloadsUnavailable,
  toPublicReleases,
} from "./public-api";

afterEach(() => {
  vi.unstubAllGlobals();
  delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
});

const asset = (name: string, platform: string, arch: string, url = `https://dl.example.test/${name}`) => ({
  name,
  platform,
  arch,
  size: 1,
  sha256: "a".repeat(64),
  url,
});

it("names installer kinds from the file name", () => {
  expect(kindFromName("A.dmg")).toBe("image");
  expect(kindFromName("A-Setup.exe")).toBe("setup");
  expect(kindFromName("a.zip")).toBe("zip");
  expect(kindFromName("a_amd64.deb")).toBe("deb");
  expect(kindFromName("a-x64.tar.gz")).toBe("tarball");
  expect(kindFromName("notes.txt")).toBe("other");
});

it("normalizes platforms and CPUs, drops non-https links and puts stable first", () => {
  const releases = toPublicReleases({
    profiles: [
      {
        id: "p",
        product_name: "Desktop",
        releases: [
          { version: "2", channel: "beta", published_at: "2026-12-20T00:00:00Z", assets: [asset("b.dmg", "darwin", "aarch64")] },
          {
            version: "1",
            channel: "stable",
            published_at: "2026-12-19T00:00:00Z",
            assets: [
              asset("a.dmg", "darwin", "arm64"),
              asset("a.deb", "linux", "x86_64"),
              asset("evil.exe", "win32", "x64", "http://dl.example.test/evil.exe"),
              asset("rel.exe", "win32", "x64", "/relative.exe"),
            ],
          },
          { version: "0", channel: "stable", published_at: "2026-12-01T00:00:00Z", assets: [asset("x.exe", "win32", "x64", "javascript:alert(1)")] },
        ],
      },
    ],
  });
  expect(releases.map((release) => release.channel)).toEqual(["stable", "beta"]);
  expect(releases[0]!.manifest.assets.map((a) => [a.name, a.platform, a.arch, a.kind])).toEqual([
    ["a.dmg", "macOS", "arm64", "image"],
    ["a.deb", "Linux", "x64", "deb"],
  ]);
  expect(releases[0]!.urls.get("a.dmg")).toBe("https://dl.example.test/a.dmg");
  expect(releases[1]!.manifest.assets[0]).toMatchObject({ platform: "macOS", arch: "arm64" });
});

it("reads the anonymous endpoint under the configured API base without the cookie", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { apiBasePath: "/api-base/" };
  const fetch = vi.fn(async () => new Response(JSON.stringify({ profiles: [] })));
  vi.stubGlobal("fetch", fetch);
  await expect(fetchPublicReleases()).resolves.toEqual([]);
  expect(fetch).toHaveBeenCalledWith(`/api-base${PUBLIC_RELEASES_PATH}`, expect.objectContaining({ credentials: "omit" }));
});

it.each([
  ["a refusal", () => new Response("{}", { status: 401 })],
  ["a malformed answer", () => new Response(JSON.stringify({ profiles: "nope" }))],
  ["a network failure", () => Promise.reject(new TypeError("offline"))],
])("treats %s as unavailable", async (_label, answer) => {
  vi.stubGlobal("fetch", vi.fn(answer));
  await expect(fetchPublicReleases()).rejects.toBeInstanceOf(PublicDownloadsUnavailable);
});
