import { useState, type FormEvent } from "react";
import { adminApi, ApiError } from "./api";
import {
  MAX_LEADER_PATTERN_LENGTH,
  MAX_LEADER_PATTERNS,
  MAX_OOPS_WINDOW_SECONDS,
  type CapturePolicy,
  type CaptureSettings,
  type WorkspaceLeaders,
} from "./contracts";
import { message, useLoad } from "./use-load";
import { useProductCapabilities } from "../features/product-capabilities";

/** Served when upload_control is operator and no window is stored. */
const DEFAULT_OOPS_WINDOW_SECONDS = 900;
const UNSET = "unset";

type Option = { value: string; label: string; detail: string };

/** Agent Relay Desktop's Upload policy wording, in the operator's voice. */
const SHARING_MODE: Option[] = [
  {
    value: UNSET,
    label: "Let each person choose",
    detail: "Each person picks what gets uploaded in Agent Relay Desktop.",
  },
  {
    value: "selected",
    label: "Only sessions each person chooses",
    detail:
      "New sessions stay local until the person turns on Upload session. Once enabled, those sessions keep uploading changes until they turn it off.",
  },
  {
    value: "new",
    label: "Automatically upload new sessions",
    detail:
      "Upload new sessions automatically. Existing sessions stay local unless the person chooses to share them.",
  },
  {
    value: "all",
    label: "Automatically upload all sessions, past and future",
    detail:
      "Every existing and future local coding session uploads automatically, without anyone selecting it first.",
  },
];

const UPLOAD_CONTROL: Option[] = [
  {
    value: UNSET,
    label: "Let each person choose",
    detail: "Each person can pause and resume their own uploads.",
  },
  {
    value: "operator",
    label: "The organization",
    detail:
      "Uploads always run; people can't pause or resume them, and an earlier pause is resumed.",
  },
  {
    value: "user",
    label: "Each person",
    detail:
      "People can pause and resume their own uploads, as the organization's setting.",
  },
];

const USER_DELETE: Option[] = [
  {
    value: UNSET,
    label: "Let each person choose",
    detail: "Agent Relay Desktop keeps its usual delete controls.",
  },
  {
    value: "true",
    label: "Allowed",
    detail: "People can delete the uploaded copies of their sessions.",
  },
  {
    value: "false",
    label: "Not allowed",
    detail: "The controls that delete uploaded sessions are removed.",
  },
];

type Draft = {
  sharing_mode: string;
  upload_control: string;
  oops_mode: "unset" | "set";
  oops_seconds: string;
  user_retroactive_delete: string;
};

/** The settings as stored: served defaults (`defaulted`) are left out, so they show as not set. */
function storedSettings(policy: CapturePolicy): CaptureSettings {
  const defaulted = new Set(policy.defaulted ?? []);
  if (defaulted.size === 0) return policy.settings;
  return Object.fromEntries(
    Object.entries(policy.settings).filter(([key]) => !defaulted.has(key)),
  ) as CaptureSettings;
}

function draftFrom(settings: CaptureSettings): Draft {
  return {
    sharing_mode: settings.sharing_mode ?? UNSET,
    upload_control: settings.upload_control ?? UNSET,
    oops_mode: settings.oops_window_seconds === undefined ? "unset" : "set",
    oops_seconds: String(
      settings.oops_window_seconds ?? DEFAULT_OOPS_WINDOW_SECONDS,
    ),
    user_retroactive_delete:
      settings.user_retroactive_delete === undefined
        ? UNSET
        : String(settings.user_retroactive_delete),
  };
}

const KNOWN = new Set([
  "sharing_mode",
  "upload_control",
  "oops_window_seconds",
  "user_retroactive_delete",
]);

/** The full settings object a PUT replaces; unknown keys are kept as read. */
function settingsFrom(
  draft: Draft,
  current: CaptureSettings,
): CaptureSettings | string {
  const settings: CaptureSettings = Object.fromEntries(
    Object.entries(current).filter(([key]) => !KNOWN.has(key)),
  );
  if (draft.sharing_mode !== UNSET)
    settings.sharing_mode = draft.sharing_mode as CaptureSettings["sharing_mode"];
  if (draft.upload_control !== UNSET)
    settings.upload_control =
      draft.upload_control as CaptureSettings["upload_control"];
  if (draft.oops_mode === "set") {
    const text = draft.oops_seconds.trim();
    const seconds = Number(text);
    if (
      !/^[0-9]+$/.test(text) ||
      !Number.isInteger(seconds) ||
      seconds > MAX_OOPS_WINDOW_SECONDS
    )
      return `The "Oops" window must be a whole number of seconds from 0 to ${MAX_OOPS_WINDOW_SECONDS.toLocaleString("en-US")}.`;
    settings.oops_window_seconds = seconds;
  }
  if (draft.user_retroactive_delete !== UNSET)
    settings.user_retroactive_delete = draft.user_retroactive_delete === "true";
  return settings;
}

const same = (a: CaptureSettings, b: CaptureSettings) =>
  JSON.stringify(Object.entries(a).sort()) ===
  JSON.stringify(Object.entries(b).sort());

export function describeSeconds(seconds: number) {
  if (seconds === 0) return "no wait";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  return [
    hours && `${hours} h`,
    minutes && `${minutes} min`,
    rest && `${rest} s`,
  ]
    .filter(Boolean)
    .join(" ");
}

type Notice = { kind: "status" | "alert"; text: string };

const NOT_ENTITLED =
  "Operator controls are turned off on this installation (SELFHOST_OPERATOR_CONTROLS on Control), so policies can be viewed but not changed. Ask whoever runs the installation to turn them on.";

export function PoliciesSection(props: { organizationId: string }) {
  const { data, error, reload } = useLoad((signal) =>
    adminApi.capturePolicy(props.organizationId, signal),
  );
  // A write's answer; whichever of it and the last load is newer is shown.
  const [written, setWritten] = useState<CapturePolicy | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const policy =
    written && (!data || written.revision >= data.revision) ? written : data;

  function failed(failure: unknown) {
    if (failure instanceof ApiError && failure.status === 409) {
      setNotice({
        kind: "alert",
        text: "Someone changed the policy since you opened this page, so nothing was saved. Loading the latest policy; make your change again once it shows a new revision.",
      });
      reload();
      return;
    }
    if (
      failure instanceof ApiError &&
      failure.code === "operator_controls_not_entitled"
    ) {
      setReadOnly(true);
      setNotice({
        kind: "alert",
        text: "Nothing was saved: operator controls are turned off on this installation.",
      });
      return;
    }
    if (failure instanceof ApiError && failure.code === "invalid_policy") {
      setNotice({
        kind: "alert",
        text: `Control refused the policy, and nothing was saved: ${failure.message}`,
      });
      return;
    }
    setNotice({ kind: "alert", text: message(failure) });
  }

  async function save(settings: CaptureSettings, revision: number) {
    setNotice(null);
    try {
      const next = await adminApi.putCapturePolicy(
        props.organizationId,
        settings,
        revision,
      );
      setWritten(next);
      setNotice({
        kind: "status",
        text: `Policy saved (revision ${next.revision}). Agent Relay Desktop applies it at the next sign-in or within 15 minutes.`,
      });
    } catch (failure) {
      failed(failure);
    }
  }

  async function clear(revision: number) {
    setNotice(null);
    try {
      const next = await adminApi.clearCapturePolicy(
        props.organizationId,
        revision,
      );
      setWritten(next);
      setNotice({
        kind: "status",
        text: `Every setting is back to each person's choice (revision ${next.revision}).`,
      });
    } catch (failure) {
      failed(failure);
    }
  }

  return (
    <section aria-labelledby="policies-title" className="card policies">
      <h2 id="policies-title">Session upload policy</h2>
      <p>
        Applies to everyone in this organization. A setting you choose here is
        locked in Agent Relay Desktop and shows “Managed by your
        organization.”; a setting left as “Let each person choose” stays each
        person’s choice. Desktop applies the policy; uploads are not checked
        against it on the server yet.
      </p>
      {/* Also after a failed reload: the policy shown may then be stale. */}
      {error && (
        <p role="alert">
          {policy
            ? `Couldn't load the latest policy, so the one shown may be out of date: ${message(error)}`
            : message(error)}{" "}
          <button type="button" onClick={reload}>
            Try again
          </button>
        </p>
      )}
      {!policy && !error && <p role="status">Loading policy…</p>}
      {policy && (
        <PolicyForm
          // A new revision (saved, reloaded or reset) starts a fresh draft.
          key={policy.revision}
          policy={policy}
          readOnly={readOnly}
          onSave={save}
          onClear={clear}
          onEdit={() => setNotice((value) => (value?.kind === "status" ? null : value))}
        />
      )}
      {notice && <p role={notice.kind}>{notice.text}</p>}
    </section>
  );
}

function PolicyForm(props: {
  policy: CapturePolicy;
  readOnly: boolean;
  onSave: (settings: CaptureSettings, revision: number) => Promise<void>;
  onClear: (revision: number) => Promise<void>;
  onEdit: () => void;
}) {
  const { policy } = props;
  const stored = storedSettings(policy);
  const [draft, setDraft] = useState(() => draftFrom(stored));
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const next = settingsFrom(draft, stored);
  const dirty = typeof next === "string" || !same(next, stored);
  const empty = Object.keys(stored).length === 0;
  const disabled = busy || props.readOnly;
  // Only the server's own answer says deletion is not set up; a pending or
  // failed capability read says nothing.
  const capabilities = useProductCapabilities();
  const deleteUnavailable =
    capabilities.status === "ready" && !capabilities.capabilities.session_delete;

  function change(patch: Partial<Draft>) {
    setDraft((value) => ({ ...value, ...patch }));
    setInvalid(null);
    props.onEdit();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (typeof next === "string") {
      setInvalid(next);
      return;
    }
    setBusy(true);
    try {
      await props.onSave(next, policy.revision);
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    setBusy(true);
    try {
      await props.onClear(policy.revision);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  const operatorUploads = draft.upload_control === "operator";
  const seconds = Number(draft.oops_seconds);

  return (
    <form
      noValidate
      onSubmit={(event) => void submit(event)}
      aria-label="Session upload policy"
    >
      <dl className="facts">
        <dt>Revision</dt>
        <dd data-testid="policy-revision">{policy.revision}</dd>
        <dt>Settings locked</dt>
        <dd>
          {empty
            ? "None: everything is each person’s choice"
            : `${Object.keys(stored).filter((key) => KNOWN.has(key)).length} of 4`}
        </dd>
      </dl>
      {props.readOnly && (
        <p className="note" data-testid="policy-read-only">
          Read only: {NOT_ENTITLED}
        </p>
      )}

      <RadioGroup
        name="sharing_mode"
        legend="What gets uploaded"
        options={SHARING_MODE}
        value={draft.sharing_mode}
        disabled={disabled}
        onChange={(value) => change({ sharing_mode: value })}
      />
      <RadioGroup
        name="upload_control"
        legend="Who controls uploading"
        options={UPLOAD_CONTROL}
        value={draft.upload_control}
        disabled={disabled}
        onChange={(value) => change({ upload_control: value })}
      />

      <fieldset className="policy-group" disabled={disabled}>
        <legend>“Oops” window before upload</legend>
        <p className="policy-help">
          Only applies when the organization controls uploading: a session
          uploads once it has been quiet for the whole window, and until then
          people can choose Don’t upload. 15 minutes when not set.
        </p>
        <label className="policy-option">
          <input
            type="radio"
            name="oops_window_seconds"
            value={UNSET}
            checked={draft.oops_mode === "unset"}
            onChange={() => change({ oops_mode: "unset" })}
          />
          <span>
            <strong>Not set</strong>
            <span>
              15 minutes while the organization controls uploading; otherwise
              sessions upload as they are captured.
            </span>
          </span>
        </label>
        <label className="policy-option">
          <input
            type="radio"
            name="oops_window_seconds"
            value="set"
            checked={draft.oops_mode === "set"}
            onChange={() => change({ oops_mode: "set" })}
          />
          <span>
            <strong>Set a window</strong>
            <span>Whole seconds from 0 (upload at once) to 86,400 (24 hours).</span>
          </span>
        </label>
        {draft.oops_mode === "set" && (
          <label className="policy-seconds">
            Seconds
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_OOPS_WINDOW_SECONDS}
              step={1}
              value={draft.oops_seconds}
              aria-describedby="oops-window-summary"
              aria-invalid={invalid ? true : undefined}
              onChange={(event) => change({ oops_seconds: event.target.value })}
            />
            <span id="oops-window-summary" className="policy-help">
              {Number.isInteger(seconds) &&
              seconds >= 0 &&
              seconds <= MAX_OOPS_WINDOW_SECONDS &&
              draft.oops_seconds.trim() !== ""
                ? describeSeconds(seconds)
                : "Enter 0 to 86,400"}
              {!operatorUploads &&
                " · has no effect unless the organization controls uploading"}
            </span>
          </label>
        )}
      </fieldset>

      <RadioGroup
        name="user_retroactive_delete"
        legend="People may delete uploaded sessions"
        options={USER_DELETE}
        value={draft.user_retroactive_delete}
        disabled={disabled}
        onChange={(value) => change({ user_retroactive_delete: value })}
        note={
          deleteUnavailable
            ? "Session deletion isn’t set up on this installation, so the web app doesn’t offer Delete session. This setting still controls Agent Relay Desktop’s delete controls."
            : undefined
        }
      />

      {invalid && <p role="alert">{invalid}</p>}
      <div className="row policy-actions">
        <button className="primary" type="submit" disabled={disabled || !dirty}>
          {busy ? "Saving…" : "Save policy"}
        </button>
        {dirty && !busy && (
          <button
            type="button"
            onClick={() => {
              setDraft(draftFrom(stored));
              setInvalid(null);
            }}
          >
            Discard changes
          </button>
        )}
        {confirming ? (
          <>
            <button
              type="button"
              className="danger"
              disabled={disabled}
              onClick={() => void clear()}
            >
              Confirm reset
            </button>
            <button type="button" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={disabled || empty}
            onClick={() => setConfirming(true)}
          >
            Reset all to let people choose
          </button>
        )}
      </div>
      {confirming && (
        <p className="note">
          This unlocks every setting in Agent Relay Desktop for everyone in the
          organization. Each person’s earlier choice is given back.
        </p>
      )}
    </form>
  );
}

function RadioGroup(props: {
  name: string;
  legend: string;
  options: Option[];
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
  note?: string;
}) {
  return (
    <fieldset className="policy-group" disabled={props.disabled}>
      <legend>{props.legend}</legend>
      {props.note && (
        <p className="policy-help" role="note">
          {props.note}
        </p>
      )}
      {props.options.map((option) => (
        <label key={option.value} className="policy-option">
          <input
            type="radio"
            name={props.name}
            value={option.value}
            checked={props.value === option.value}
            onChange={() => props.onChange(option.value)}
          />
          <span>
            <strong>{option.label}</strong>
            <span>{option.detail}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * One pattern per line: trimmed, blank lines dropped, duplicates collapsed in
 * first-seen order (as Control stores them). A string is the reason the list
 * is refused before anything is sent.
 */
export function leaderPatternsFrom(text: string): string[] | string {
  const patterns = [
    ...new Set(
      text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  ];
  const long = patterns.findIndex(
    (pattern) => pattern.length > MAX_LEADER_PATTERN_LENGTH,
  );
  if (long !== -1)
    return `Pattern ${long + 1} is ${patterns[long]!.length} characters long; each pattern can be at most ${MAX_LEADER_PATTERN_LENGTH}.`;
  if (patterns.length > MAX_LEADER_PATTERNS)
    return `There are ${patterns.length} patterns; a workspace can have at most ${MAX_LEADER_PATTERNS}.`;
  return patterns;
}

export function WorkspaceLeadersSection(props: { workspaceId: string }) {
  const { data, error, reload } = useLoad((signal) =>
    adminApi.getWorkspaceLeaders(props.workspaceId, signal),
  );
  // A write's answer is shown until the next explicit reload.
  const [written, setWritten] = useState<WorkspaceLeaders | null>(null);
  const [saves, setSaves] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const leaders = written ?? data;

  async function save(patterns: string[]) {
    setNotice(null);
    try {
      const next = await adminApi.setWorkspaceLeaders(props.workspaceId, patterns);
      setWritten(next);
      setSaves((value) => value + 1);
      setNotice({
        kind: "status",
        text: "Leaders saved. Hosts pick up the change within about a minute.",
      });
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "invalid_request") {
        setNotice({
          kind: "alert",
          text: `Control refused the patterns, and nothing was saved: ${failure.message}`,
        });
        return;
      }
      if (
        failure instanceof ApiError &&
        failure.code === "workspace_leaders_unavailable"
      ) {
        setNotice({
          kind: "alert",
          text: `The relay engine could not be reached, so nothing was saved: ${failure.message}`,
        });
        return;
      }
      setNotice({ kind: "alert", text: message(failure) });
    }
  }

  return (
    <section aria-labelledby="leaders-title" className="card policies">
      <h2 id="leaders-title">Workspace leaders</h2>
      <p>
        Agents whose direct messages the hosts in this workspace treat as
        instructions from a lead. Hosts refresh the list about once a minute.
      </p>
      {error && (
        <p role="alert">
          {leaders
            ? `Couldn't load the latest leaders, so the ones shown may be out of date: ${message(error)}`
            : message(error)}{" "}
          <button
            type="button"
            onClick={() => {
              setWritten(null);
              reload();
            }}
          >
            Try again
          </button>
        </p>
      )}
      {!leaders && !error && <p role="status">Loading leaders…</p>}
      {leaders && (
        <LeadersForm
          // A fresh draft after each load or save.
          key={`${saves}:${leaders.patterns.join("\n")}`}
          leaders={leaders}
          onSave={save}
          onEdit={() => setNotice((value) => (value?.kind === "status" ? null : value))}
        />
      )}
      {notice && <p role={notice.kind}>{notice.text}</p>}
    </section>
  );
}

function LeadersForm(props: {
  leaders: WorkspaceLeaders;
  onSave: (patterns: string[]) => Promise<void>;
  onEdit: () => void;
}) {
  const saved = props.leaders.patterns.join("\n");
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState<string | null>(null);
  const next = leaderPatternsFrom(draft);
  const dirty =
    typeof next === "string" || next.join("\n") !== props.leaders.patterns.join("\n");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (typeof next === "string") {
      setInvalid(next);
      return;
    }
    setBusy(true);
    try {
      await props.onSave(next);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void submit(event)}
      aria-label="Workspace leaders"
    >
      <fieldset className="policy-group" disabled={busy}>
        <legend>Leader patterns</legend>
        <p className="policy-help" id="leader-patterns-help">
          One agent name pattern per line, at most {MAX_LEADER_PATTERNS}{" "}
          patterns of up to {MAX_LEADER_PATTERN_LENGTH} characters. A pattern
          matches the whole agent name and is case-sensitive; <code>*</code>{" "}
          matches any run of characters and <code>?</code> matches one
          character. A line without either is an exact agent name. Duplicate
          lines are collapsed.
        </p>
        <textarea
          className="policy-patterns"
          aria-label="Leader patterns"
          aria-describedby="leader-patterns-help"
          aria-invalid={invalid ? true : undefined}
          rows={6}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          placeholder={"lead\nreview-*"}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setInvalid(null);
            props.onEdit();
          }}
        />
      </fieldset>

      {invalid && <p role="alert">{invalid}</p>}
      <div className="row policy-actions">
        <button className="primary" type="submit" disabled={busy || !dirty}>
          {busy ? "Saving…" : "Save leaders"}
        </button>
        {dirty && !busy && (
          <button
            type="button"
            onClick={() => {
              setDraft(saved);
              setInvalid(null);
            }}
          >
            Discard changes
          </button>
        )}
      </div>

      <fieldset className="policy-group">
        <legend>Currently matched leaders</legend>
        {props.leaders.leaders.length ? (
          <ul aria-label="Currently matched leaders" data-testid="matched-leaders">
            {props.leaders.leaders.map((leader) => (
              <li key={leader.agent_id}>{leader.name}</li>
            ))}
          </ul>
        ) : (
          <p className="policy-help" data-testid="matched-leaders">
            {props.leaders.patterns.length
              ? "No agent in this workspace matches these patterns right now."
              : "No leaders are set."}
          </p>
        )}
      </fieldset>
    </form>
  );
}
