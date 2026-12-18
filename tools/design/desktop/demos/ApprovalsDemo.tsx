// Demo 1, beats 5–6 on the desktop (design-notes/demos/demo-1-approvals.md), played from the dev bar:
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

type Step = 0 | 5 | 6;
/** How long the Inbox stays empty before beat 6's request arrives */
const ARRIVE_AFTER_MS = 1800;

export function ApprovalsDemo({ openInbox }: { openInbox: (id?: string) => void }) {
  const [step, setStep] = useState<Step>(0);
  // Beat 6's arrival, said the way the Mac says it: a notification in the top right, gone after a while
  const [notice, setNotice] = useState(false);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(false), 6000);
    return () => clearTimeout(t);
  }, [notice]);
  const start = () => {
    clearTimeout(arrival.current);
    restartDemo(DEMO_REQUESTS);
    setStep(0);
    setNotice(false);
    openInbox("demo-dns");
  };
  const fromPhone = () => {
    receive(DECIDED_ON_PHONE);
    setStep(5);
  };
  // The Inbox goes empty first – nothing decided left on the right – and a moment later the new request arrives
  const arrival = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(arrival.current), []);
  const arrives = () => {
    setStep(6);
    openInbox(undefined);
    arrival.current = setTimeout(() => {
      receive({}, [DNS_AGAIN]);
      setNotice(true);
    }, ARRIVE_AFTER_MS);
  };
  return (
    <>
    {/* On body: the dev bar it's written in would hold a fixed element to itself */}
    {notice &&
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
    )}
    <div className="dk-datatoggle dk-demo1" role="group" aria-label="Demo 1: Approvals from anywhere">
      <span className="dk-demo1__label">Demo 1</span>
      <button type="button" aria-pressed={step === 0} onClick={start} title="Ana at her desk, the DNS request open">
        Start
      </button>
      <button type="button" aria-pressed={step === 5} disabled={step !== 0} onClick={fromPhone} title="Beat 5: what Ana decided on her phone arrives">
        5 · Decided on phone
      </button>
      <button type="button" aria-pressed={step === 6} disabled={step !== 5} onClick={arrives} title="Beat 6: infra-staging asks again">
        6 · New request
      </button>
    </div>
    </>
  );
}
