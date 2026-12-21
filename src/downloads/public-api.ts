import { z } from "zod";
import { apiBasePath } from "../app-path";
import type { FeedAsset, FeedManifest } from "../admin/contracts";

/**
 * relay-control's anonymous list of the site's Desktop releases (every
 * site-wide profile): `GET /api/v1/desktop/site-downloads`, also served under
 * the dashboard's API base (`/cloud/api`). The path and the answer's shape
 * live only here.
 */
export const PUBLIC_RELEASES_PATH = "/v1/desktop/site-downloads";
/**
 * An asset's anonymous download (`download_path`), relay-control's OpenAPI
 * pattern: it keeps the prefix the catalog was read under, `/cloud/api/v1/…`
 * (the dashboard's mount) or `/api/v1/…`. Anchored and strict, so another
 * prefix, origin or scheme, a dot segment, a query, a fragment or a control
 * character never matches.
 */
const DOWNLOAD_PATH = /^(?:\/cloud)?\/api(\/v1\/desktop\/site-downloads\/[a-z0-9]{1,32}\/assets\/a_[0-9A-Za-z]{1,64})$/;

const siteAssetSchema = z.object({
  id: z.string(),
  name: z.string(),
  platform: z.string(),
  arch: z.string(),
  os_floor: z.number().optional(),
  kind: z.string().optional(),
  size: z.number(),
  sha256: z.string(),
  download_path: z.string(),
});
const siteReleaseSchema = z.object({
  version: z.string(),
  published_at: z.string(),
  assets: z.array(siteAssetSchema),
});
const siteProfileSchema = z.object({
  id: z.string(),
  asset_prefix: z.string().nullable().optional(),
  channels: z.object({
    stable: siteReleaseSchema.nullable().optional(),
    beta: siteReleaseSchema.nullable().optional(),
  }),
});
export const publicReleasesSchema = z.object({ profiles: z.array(siteProfileSchema) });
export type PublicReleases = z.infer<typeof publicReleasesSchema>;

/** One release as the download components draw it, with each asset's download link. */
export type PublicRelease = {
  key: string;
  profileId: string;
  productName: string | null;
  channel: "stable" | "beta";
  manifest: FeedManifest;
  urls: ReadonlyMap<string, string>;
};

export class PublicDownloadsUnavailable extends Error {}

const PLATFORMS: Record<string, string> = {
  macos: "macOS",
  mac: "macOS",
  darwin: "macOS",
  osx: "macOS",
  windows: "Windows",
  win: "Windows",
  win32: "Windows",
  linux: "Linux",
};
const ARCHES: Record<string, string> = {
  arm64: "arm64",
  aarch64: "arm64",
  x64: "x64",
  x86_64: "x64",
  amd64: "x64",
};

/** The installer kind from the file name, for an asset that does not carry one. */
export function kindFromName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".dmg")) return "image";
  if (lower.endsWith(".exe") || lower.endsWith(".msi")) return "setup";
  if (lower.endsWith(".zip")) return "zip";
  if (lower.endsWith(".deb")) return "deb";
  if (lower.endsWith(".tar.gz") || lower.endsWith(".tgz")) return "tarball";
  return "other";
}

/**
 * The same-origin link for a `download_path` under the API base: relaycontrol
 * answers `/cloud/api/v1/desktop/site-downloads/…` or `/api/v1/…`; either is
 * reached as `<apiBasePath>/v1/desktop/site-downloads/…`. Anything else is
 * dropped.
 */
export function siteDownloadHref(downloadPath: string): string | null {
  const match = DOWNLOAD_PATH.exec(downloadPath);
  return match ? `${apiBasePath()}${match[1]}` : null;
}

/** Stable first, then beta, per profile; a release with no offered asset is left out. */
export function toPublicReleases(answer: PublicReleases): PublicRelease[] {
  return answer.profiles.flatMap((profile) =>
    (["stable", "beta"] as const).flatMap((channel) => {
      const release = profile.channels[channel];
      if (!release) return [];
      const urls = new Map<string, string>();
      const assets: FeedAsset[] = [];
      for (const asset of release.assets) {
        const url = siteDownloadHref(asset.download_path);
        if (!url || urls.has(asset.id)) continue;
        urls.set(asset.id, url);
        assets.push({
          id: asset.id,
          name: asset.name,
          platform: PLATFORMS[asset.platform.toLowerCase()] ?? asset.platform,
          arch: ARCHES[asset.arch.toLowerCase()] ?? asset.arch,
          ...(asset.os_floor !== undefined ? { os_floor: asset.os_floor } : {}),
          kind: asset.kind || kindFromName(asset.name),
          size: asset.size,
          sha256: asset.sha256,
        });
      }
      if (!assets.length) return [];
      return [
        {
          key: `${profile.id}:${channel}`,
          profileId: profile.id,
          productName: profile.asset_prefix?.trim() || null,
          channel,
          manifest: { version: release.version, published_at: release.published_at, assets },
          urls,
        },
      ];
    }),
  );
}

/** Anonymous: sends no cookie. Any failure reads as "not available yet". */
export async function fetchPublicReleases(signal?: AbortSignal): Promise<PublicRelease[]> {
  let response: Response;
  try {
    response = await fetch(`${apiBasePath()}${PUBLIC_RELEASES_PATH}`, {
      signal,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      headers: { Accept: "application/json" },
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new PublicDownloadsUnavailable("unreachable");
  }
  if (!response.ok) throw new PublicDownloadsUnavailable(`status ${response.status}`);
  const parsed = publicReleasesSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new PublicDownloadsUnavailable("malformed");
  return toPublicReleases(parsed.data);
}
