// Demo 1, beats 5–6 on the desktop (design-notes/demos/demo-1-approvals.md), played from the demo rail:
//  Start – Ana at her desk: the Inbox with the DNS request open, the stack still waiting here.
//  5 – what she decided on her phone arrives: the requests move to Done, the open one says "Already decided."
//  6 – later: the decided card is gone, the Inbox empty (Florian, 17.12.); then a new request from
//      infra-staging comes in and fills it; she approves it with the button.
// The presenter steps through them; everything else is the app's own Inbox.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HarnessLogo } from "../../operator/WeekPanel";
import { receive, restartDemo } from "../inbox";
import { DECIDED_ON_PHONE, DEMO_AGENT, DEMO_REQUESTS, DNS_AGAIN } from "./approvals-data";

type Step = "start" | "phone" | "again";
/** How long the Inbox stays empty before beat 6's request arrives */
const ARRIVE_AFTER_MS = 1800;

/** Plays any step from any state: what comes before it in the story has then happened */
export function useApprovalsDemo(openInbox: (id?: string) => void) {
  // Beat 6's arrival, said the way the Mac says it: a notification in the top right, gone after a while
  const [notice, setNotice] = useState(false);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(false), 6000);
    return () => clearTimeout(t);
  }, [notice]);
  // The Inbox goes empty first – nothing decided left on the right – and a moment later the new request arrives
  const arrival = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(arrival.current), []);
  const play = (step: Step) => {
    clearTimeout(arrival.current);
    setNotice(false);
    restartDemo(DEMO_REQUESTS);
    if (step !== "start") receive(DECIDED_ON_PHONE);
    openInbox(step === "again" ? undefined : "demo-dns");
    if (step === "again")
      arrival.current = setTimeout(() => {
        receive({}, [DNS_AGAIN]);
        setNotice(true);
      }, ARRIVE_AFTER_MS);
  };
  return {
    play,
    // On body: over the window, wherever it's rendered
    notice:
      notice &&
      createPortal(
      <button
        type="button"
        className="dk-demo1-notice"
        onClick={() => {
          setNotice(false);
          openInbox(DNS_AGAIN.id);
        }}
      >
        <HarnessLogo source="claude" />
        <span className="dk-demo1-notice__text">
          <span className="dk-demo1-notice__head">
            {DEMO_AGENT} needs you <span className="dk-demo1-notice__when">now</span>
          </span>
          <span className="dk-demo1-notice__body">{DNS_AGAIN.title}</span>
        </span>
      </button>,
        document.body,
      ),
  };
}
