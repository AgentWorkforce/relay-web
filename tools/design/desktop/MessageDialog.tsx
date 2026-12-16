// "New message" to an agent on the relay – the pattern of X, Whop and Instagram's new-message dialogs:
// first pick who (a searchable list of the agents on the relay), then write. The chosen agent becomes a
// chip in the To row; the list gives way to the message. ⌘↩ sends.
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, X } from "lucide-react";
import { HarnessLogo } from "../operator/WeekPanel";
import { faceOf } from "../operator2/brands";
import { ME, machineName, type DesktopSession } from "./model";
import { inWindow, useDialogKeys } from "./parts";

const where = (a: DesktopSession) => (a.owner === ME ? machineName(String(a.machine)) : a.owner);

export function MessageDialog({ to: initialTo, draft = "", agents, onClose, onSent }: { to: string; draft?: string; agents: DesktopSession[]; onClose: () => void; onSent: (to: string) => void }) {
  // By session id first (two teammates can both run "@cache-reviewer"), then by agent name
  const byName = (name: string) => agents.find((a) => a.id === name) ?? agents.find((a) => a.agentName === name.replace(/^@/, ""));
  const shared = (a: DesktopSession) => agents.filter((x) => x.agentName === a.agentName).length > 1;
  const [picked, setPicked] = useState<DesktopSession | undefined>(() => byName(initialTo));
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [text, setText] = useState(draft);
  const search = useRef<HTMLInputElement>(null);
  const message = useRef<HTMLTextAreaElement>(null);
  const card = useRef<HTMLFormElement>(null);
  useDialogKeys(card, onClose);

  const q = query.replace(/^@/, "").trim().toLowerCase();
  const options = useMemo(
    () => agents.filter((a) => !q || a.agentName.includes(q) || a.title.toLowerCase().includes(q) || a.owner.toLowerCase().includes(q)),
    [agents, q],
  );
  useEffect(() => {
    setActive(0);
  }, [q]);
  useEffect(() => {
    (picked ? message : search).current?.focus();
  }, [picked]);

  const pick = (a: DesktopSession) => {
    setPicked(a);
    setQuery("");
  };
  const send = () => {
    if (picked && text.trim()) onSent(picked.agentName);
  };

  return inWindow(
    <div className="ac2-dialog" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        ref={card}
        className="ac2-dialog__card dk-msg"
        role="dialog"
        aria-modal="true"
        aria-label="New message"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <header className="dk-msg__head">
          <span className="ac2-dialog__title">New message</span>
          <button type="button" className="dk-iconbtn" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </header>

        <div className="dk-msg__to">
          <span className="dk-msg__label">To</span>
          {picked ? (
            <span className="dk-msg__chip">
              <HarnessLogo source={picked.harness} />
              <b title={`@${picked.agentName}`}>@{picked.agentName}</b>
              {shared(picked) && <small>{where(picked)}</small>}
              <button type="button" aria-label={`Remove @${picked.agentName}`} onClick={() => setPicked(undefined)}>
                <X size={12} />
              </button>
            </span>
          ) : (
            <input
              ref={search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search agents on the relay…"
              role="combobox"
              aria-expanded="true"
              aria-controls="dk-msg-list"
              aria-activedescendant={options[active] ? `dk-msg-${options[active]!.id}` : undefined}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((i) => Math.min(i + 1, options.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((i) => Math.max(i - 1, 0));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  if (options[active]) pick(options[active]!);
                } else if (e.key === "Backspace" && !query && picked) setPicked(undefined);
              }}
            />
          )}
        </div>

        {picked ? (
          <>
            <textarea
              ref={message}
              className="dk-msg__text"
              rows={6}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={`What should @${picked.agentName} do or know?`}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <footer className="dk-msg__foot">
              <span className="dk-msg__hint">
                Arrives in “{picked.title}” on {where(picked)}
              </span>
              <span className="dk-msg__keys" aria-hidden="true">
                ⌘↩
              </span>
              <button type="submit" className="dk-msg__send" disabled={!text.trim()} aria-label="Send">
                <ArrowUp size={16} />
              </button>
            </footer>
          </>
        ) : (
          <div className="dk-msg__list" id="dk-msg-list" role="listbox" aria-label="Agents on the relay">
            <span className="dk-msg__section">{q ? `${options.length} on the relay` : "On the relay"}</span>
            {options.map((a, i) => (
              <button
                key={a.id}
                id={`dk-msg-${a.id}`}
                type="button"
                role="option"
                aria-selected={i === active}
                data-active={i === active || undefined}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(a)}
              >
                <span className="dk-who">
                  <HarnessLogo source={a.harness} />
                  {a.owner !== ME && <img src={faceOf(a.owner)} alt="" />}
                </span>
                <span className="dk-msg__name">
                  <b>@{a.agentName}</b>
                  <small>{a.title}</small>
                </span>
                <span className="dk-msg__where" title={where(a)}>
                  {where(a)}
                </span>
              </button>
            ))}
            {options.length === 0 && <p className="dk-msg__empty">No agent on the relay matches “{query}”.</p>}
          </div>
        )}
      </form>
    </div>,
  );
}
