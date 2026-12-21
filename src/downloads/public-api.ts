import { z } from "zod";
import { apiBasePath } from "../app-path";
import type { FeedAsset, FeedManifest } from "../admin/contracts";

/**
 * relay-control's anonymous list of the site's Desktop releases (every
 * site-wide profile). The path and the answer's shape live only here, so a
 * change on the Control side is a change to this file.
 */
export const PUBLIC_RELEASES_PATH = "/v1/desktop-feed/public/releases";

const publicAssetSchema = z.object({
  name: z.string(),
  platform: z.string(),
  arch: z.string(),
  size: z.number(),
  sha256: z.string(),
  url: z.string(),
});
const publicReleaseSchema = z.object({
  version: z.string(),
  channel: z.string(),
  published_at: z.string(),
  assets: z.array(publicAssetSchema),
});
const publicProfileSchema = z.object({
  id: z.string(),
  product_name: z.string().nullable().optional(),
  releases: z.array(publicReleaseSchema),
});
export const publicReleasesSchema = z.object({ profiles: z.array(publicProfileSchema) });
export type PublicReleases = z.infer<typeof publicReleasesSchema>;

/** One release as the download components draw it, with each asset's direct link. */
export type PublicRelease = {
  key: string;
  profileId: string;
  productName: string | null;
  channel: string;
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

/** The installer kind the download components sort and label by, from the file name. */
export function kindFromName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".dmg")) return "image";
  if (lower.endsWith(".exe") || lower.endsWith(".msi")) return "setup";
  if (lower.endsWith(".zip")) return "zip";
  if (lower.endsWith(".deb")) return "deb";
  if (lower.endsWith(".tar.gz") || lower.endsWith(".tgz")) return "tarball";
  return "other";
}

/** Only absolute https links are offered; anything else is dropped. */
function httpsUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

/** Releases with at least one offered asset, stable before beta within each profile. */
export function toPublicReleases(answer: PublicReleases): PublicRelease[] {
  return answer.profiles.flatMap((profile) =>
    [...profile.releases]
      .sort((a, b) => Number(a.channel === "beta") - Number(b.channel === "beta"))
      .flatMap((release) => {
        const urls = new Map<string, string>();
        const assets: FeedAsset[] = [];
        for (const asset of release.assets) {
          const url = httpsUrl(asset.url);
          if (!url || urls.has(asset.name)) continue;
          urls.set(asset.name, url);
          assets.push({
            id: asset.name,
            name: asset.name,
            platform: PLATFORMS[asset.platform.toLowerCase()] ?? asset.platform,
            arch: ARCHES[asset.arch.toLowerCase()] ?? asset.arch,
            kind: kindFromName(asset.name),
            size: asset.size,
            sha256: asset.sha256,
          });
        }
        if (!assets.length) return [];
        return [
          {
            key: `${profile.id}:${release.channel}:${release.version}`,
            profileId: profile.id,
            productName: profile.product_name?.trim() || null,
            channel: release.channel,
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
