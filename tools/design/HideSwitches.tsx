// Hides and shows everything that steers a prototype but isn't part of its design (Florian, 27.12.): the round and
// data switches and the demo rail, on web and desktop – for a clean screen while presenting or recording.
// ⌥H (Alt+H) works everywhere, also while typing. The button that says so sits with the switches and goes with them.
// Kept for this tab, so it survives going from page to page; a new tab always shows them.
import { useEffect } from "react";
import "./hide-switches.css";

const KEY = "agent-relay.workbench.switches-off";
const root = document.documentElement;
const MAC = /mac|iphone|ipad/i.test(navigator.platform);
const KEYS = MAC ? "⌥H" : "Alt+H";

function toggle() {
  const off = root.dataset.switches !== "off";
  if (off) root.dataset.switches = "off";
  else delete root.dataset.switches;
  try {
    if (off) sessionStorage.setItem(KEY, "1");
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage blocked – hidden until the next reload
  }
}

try {
  if (sessionStorage.getItem(KEY)) root.dataset.switches = "off";
} catch {
  // Storage blocked – they show
}

export function HideSwitches() {
  useEffect(() => {
    // By the key's place, not its letter: ⌥H types "ª" on a Mac
    const key = (e: KeyboardEvent) => {
      if (e.code !== "KeyH" || !e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      if (!e.repeat) toggle();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
  return (
    <button type="button" data-slot="hide-switches" className="hide-switches" aria-keyshortcuts="Alt+H" title={`Hide all switches. ${KEYS} brings them back.`} onClick={toggle}>
      Hide <kbd>{KEYS}</kbd>
    </button>
  );
}
