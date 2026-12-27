// Demo mode for the demo week (call with Khaliq, 16.12.2026): five demos built on top of the current
// prototypes, never inside them. Current stays as it is; Demo adds the demos' pages, data and entry points.
// Demo code lives in its own folders (operator2/demos/, desktop/demos/); shared files only get small hooks
// behind isDemo(), so a demo is easy to drop or to move into the current prototype later.
//
// Web: always on since 27.12. (Florian); ?gen=1|2|3 in a link still shows the earlier rounds (operator/gen.ts).
// Desktop: always on since 27.12. (Florian); the demos' steps are in the rail left of the window
// (desktop/demos/DemoRail.tsx). ?demo=0 in a link still shows the prototype without them.

/** Desktop only: on, unless the link says ?demo=0 (the address keeps it) */
export const desktopDemo = () => typeof location === "undefined" || new URLSearchParams(location.search).get("demo") !== "0";
