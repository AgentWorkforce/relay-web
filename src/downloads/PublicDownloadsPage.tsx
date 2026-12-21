import { useEffect, useState } from "react";
import { Monitor } from "lucide-react";
import { appPath } from "../app-path";
import { adminApi } from "../admin/api";
import {
  DesktopDownloads,
  ReleaseDownloads,
  productName,
  useDetectedPlatform,
  type DetectedPlatform,
} from "../admin/downloads";
import s from "../admin/downloads.module.css";
import "../admin/admin.css";
import { Skeleton } from "../shell/ui";
import { BrandLockup } from "../shell/brand";
import { branding } from "../shell/branding";
import { fetchPublicReleases, type PublicRelease } from "./public-api";

type Load =
  | { state: "loading" }
  | { state: "ready"; releases: PublicRelease[] }
  | { state: "unavailable" };

function releaseLabel(release: PublicRelease, many: boolean): string {
  const channel = release.channel === "beta" ? "Beta" : "Stable";
  const product = many && release.productName ? ` · ${release.productName}` : "";
  return `${channel} · ${release.manifest.version}${product}`;
}

/**
 * The site's Desktop installers at `<app path>/downloads`, open without
 * signing in: relaycontrol's anonymous public releases list. A signed-in
 * visitor also gets the workspace's own downloads card below it. This page
 * never sends anyone to sign in.
 */
export function PublicDownloadsPage(props: {
  navigate?: (url: string) => void;
  /** Tests fix the visitor's platform; the browser's is detected otherwise. */
  platform?: DetectedPlatform;
}) {
  const navigate = props.navigate ?? ((url: string) => window.location.assign(url));
  const detected = useDetectedPlatform(props.platform);
  const brand = branding();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [signedIn, setSignedIn] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);

  useEffect(() => {
    const attempt = new AbortController();
    fetchPublicReleases(attempt.signal).then(
      (releases) => {
        if (!attempt.signal.aborted) setLoad({ state: "ready", releases });
      },
      () => {
        if (!attempt.signal.aborted) setLoad({ state: "unavailable" });
      },
    );
    // Only to decide whether to add the workspace card; a refusal is ignored.
    adminApi.context(attempt.signal).then(
      () => {
        if (!attempt.signal.aborted) setSignedIn(true);
      },
      () => undefined,
    );
    return () => attempt.abort();
  }, []);

  const releases = load.state === "ready" ? load.releases : [];
  const current = releases.find((release) => release.key === chosen) ?? releases[0];
  const many = new Set(releases.map((release) => release.profileId)).size > 1;

  return (
    <div className={`settings ${s.page}`}>
      <div className={s.detail}>
        <a
          href={appPath()}
          aria-label={`${brand.productName} home`}
          className="mb-8 flex w-fit items-center gap-2.5 rounded-md"
        >
          <BrandLockup
            brand={brand}
            markClassName="h-6"
            wordmarkClassName="h-5"
            logoClassName="h-6 w-auto max-w-[200px] object-contain object-left"
          />
        </a>
        <div className={s.stack}>
          <section aria-labelledby="public-downloads-title" className="card">
            <div className={s.embedded}>
              <h1 id="public-downloads-title" className="text-xl font-semibold">
                Download {productName()}
              </h1>
              <p className={s.intro}>
                Installers for macOS, Windows and Linux. Each file lists its SHA-256 checksum.
              </p>
              {load.state === "loading" && (
                <div role="status" aria-label="Loading downloads…" className={s.stack}>
                  <span className="sr-only">Loading downloads…</span>
                  <Skeleton className="h-40 w-full" />
                  <Skeleton className="h-64 w-full" />
                </div>
              )}
              {load.state !== "loading" && !current && (
                <div className={s.empty}>
                  <Monitor aria-hidden="true" />
                  <p>Desktop downloads aren&rsquo;t available yet.</p>
                  <span>Check back soon.</span>
                </div>
              )}
              {current && (
                <div className={s.stack}>
                  {releases.length > 1 && (
                    <div className={s.channels} role="radiogroup" aria-label="Release">
                      {releases.map((release) => (
                        <button
                          key={release.key}
                          type="button"
                          role="radio"
                          aria-checked={release.key === current.key}
                          className={s.channel}
                          onClick={() => setChosen(release.key)}
                        >
                          {releaseLabel(release, many)}
                        </button>
                      ))}
                    </div>
                  )}
                  <ReleaseDownloads
                    key={current.key}
                    manifest={current.manifest}
                    urlFor={(asset) => current.urls.get(asset.id)}
                    badge={current.channel === "beta" ? "Beta" : null}
                    detected={detected}
                    navigate={navigate}
                  />
                </div>
              )}
            </div>
          </section>
          {signedIn && <DesktopDownloads navigate={navigate} platform={props.platform} />}
        </div>
      </div>
    </div>
  );
}
