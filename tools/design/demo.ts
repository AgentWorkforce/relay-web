// Demo mode for the demo week (call with Khaliq, 16.12.2026): five demos built on top of the current
// prototypes, never inside them. Current stays as it is; Demo adds the demos' pages, data and entry points.
// Demo code lives in its own folders (operator2/demos/, desktop/demos/); shared files only get small hooks
// behind isDemo(), so a demo is easy to drop or to move into the current prototype later.
//
// Web: Demo is the fourth button of the round switch (?gen=demo, see operator/GenSwitch.tsx).
// Desktop: the "Current | Demo" switch in the bar at the bottom (?demo=1|0, remembered).

const DESKTOP_KEY = "agent-relay.workbench.desktop-demo";

/** Desktop only: ?demo=1|0 in a link decides and is remembered; otherwise the last choice, Current by default */
export function desktopDemo(): boolean {
  const fromUrl = new URLSearchParams(location.search).get("demo");
  if (fromUrl === "1" || fromUrl === "0") {
    try {
      localStorage.setItem(DESKTOP_KEY, fromUrl);
    } catch {
      // Storage blocked – the link still decides for this visit
    }
    return fromUrl === "1";
  }
  try {
    return localStorage.getItem(DESKTOP_KEY) === "1";
  } catch {
    return false;
  }
}

export function setDesktopDemo(on: boolean) {
  const q = new URLSearchParams(location.search);
  q.set("demo", on ? "1" : "0");
  location.search = q.toString();
}
