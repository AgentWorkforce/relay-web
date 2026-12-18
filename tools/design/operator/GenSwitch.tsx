// The workbench's generation switch, bottom left: v1 is the prototype as Khaliq reviewed it on
// 25 Nov 2026 and stays frozen; v2 is the iteration on his feedback; v3 adds the prospect report (1 Dec).
// `?gen=1|2|3` in a link picks one and is remembered; without any, v2 opens.
// Demo (?gen=demo, 17 Dec) is round 3 plus the five demos for the demo week, see ../demo.ts.
import { useLayoutEffect, useState } from "react";

const KEY = "agent-relay.workbench.gen";
export type Gen = "1" | "2" | "3" | "demo";
const GENS: readonly Gen[] = ["1", "2", "3", "demo"];
const isGen = (g: string | null): g is Gen => GENS.includes(g as Gen);

export function currentGen(): Gen {
  const fromUrl = new URLSearchParams(location.search).get("gen");
  if (isGen(fromUrl)) {
    try {
      localStorage.setItem(KEY, fromUrl);
    } catch {
      // Storage blocked – the link still decides for this visit
    }
    return fromUrl;
  }
  try {
    const kept = localStorage.getItem(KEY);
    if (isGen(kept)) return kept;
  } catch {
    // Storage blocked – fall back to the newest
  }
  return "2";
}

function switchTo(gen: Gen) {
  const url = new URL(location.href);
  url.searchParams.set("gen", gen);
  // Each generation has its own pages; start each on its first page
  url.searchParams.delete("page");
  url.searchParams.delete("v");
  url.searchParams.delete("id");
  // v2 lives in the operator area only
  if (gen !== "1") url.pathname = url.pathname.replace(/^\/dashboard\//, "/operator/");
  location.href = url.href;
}

const TITLE: Record<Gen, string> = {
  "1": "Round 1: the whole design as reviewed on 25 Nov",
  "2": "Round 2: the whole design as of 30 Nov",
  "3": "Round 3: round 2 plus the prospect report – the current prototype",
  demo: "Round 3 plus the five demos for the demo week",
};

/**
 * Sits at the bottom of the wide sidebar, in both generations – never over the page's content.
 * In v2 the account sits at the sidebar's foot, so the switch stays just above it.
 */
export function GenSwitch({ gen }: { gen: Gen }) {
  const [left, setLeft] = useState(16);
  useLayoutEffect(() => {
    const side = document.querySelector<HTMLElement>(".ui-as-side");
    if (!side) return;
    const place = () => setLeft(Math.round(side.getBoundingClientRect().left) + 12);
    place();
    const ro = new ResizeObserver(place);
    ro.observe(side);
    addEventListener("resize", place);
    return () => {
      ro.disconnect();
      removeEventListener("resize", place);
    };
  }, []);
  return (
    <nav className="gen-switch" aria-label="Design round" style={{ left, bottom: gen !== "1" ? 60 : 16 }}>
      {GENS.map((g) => (
        <button key={g} type="button" data-slot="gen-switch" aria-pressed={gen === g} title={TITLE[g]} onClick={() => gen !== g && switchTo(g)}>
          {g === "demo" ? "Demo" : `R${g}`}
        </button>
      ))}
    </nav>
  );
}
