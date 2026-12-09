import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { appPath, redirectBrowser, serverLoginHref } from "../app-path";
import { primaryAction } from "../device/DevicePage";
import { BrandLockup } from "../shell/brand";
import { branding } from "../shell/branding";
import {
  fetchLoginConfig,
  signInApi,
  SignInError,
  type LoginConfig,
  type SignInView,
} from "./api";

// Dark values match the device page; light values follow the same roles.
const secondaryAction =
  "inline-flex min-h-10 items-center justify-center rounded-md border border-[#b6c4d0] bg-transparent px-4 text-sm font-medium text-[#111827] transition-colors hover:bg-[#eef2f6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f6f9f] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#496174] dark:text-[#e8f0f7] dark:hover:bg-[#24394b] dark:active:bg-[#1c3041] dark:focus-visible:outline-[#80bfe5]";
const inputClass =
  "mt-2 w-full rounded-md border border-[#b6c4d0] bg-white px-4 py-2.5 text-sm text-[#111827] outline-none transition-colors placeholder:text-[#6b7280] focus:border-[#2f6f9f] focus-visible:ring-2 focus-visible:ring-[#2f6f9f]/30 dark:border-[#30485e] dark:bg-[#101c29] dark:text-[#e8f0f7] dark:placeholder:text-[#8298aa] dark:focus:border-[#80bfe5] dark:focus-visible:ring-[#80bfe5]/30";
const labelClass = "block text-sm font-medium text-[#4b5563] dark:text-[#a9bdce]";
const linkClass =
  "text-[#2f6f9f] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f6f9f] dark:text-[#80bfe5] dark:focus-visible:outline-[#80bfe5]";
const mutedClass = "text-sm leading-6 text-[#4b5563] dark:text-[#a9bdce]";

const HEADINGS: Record<SignInView, string> = {
  "sign-in": "Sign in",
  register: "Create your password",
  "forgot-password": "Reset your password",
};

type Target = { next: string; invite: string | null };

function viewHref(view: SignInView, { next, invite }: Target): string {
  const query = new URLSearchParams({ next });
  if (invite) query.set("invite", invite);
  return `#/${view}?${query}`;
}

/** The browser sign-in routes redeem a pending invite themselves, so carry it. */
function providerHref(provider: "oidc" | "microsoft", { next, invite }: Target): string {
  const query = new URLSearchParams({ next });
  if (invite) query.set("invite", invite);
  return `/login/${provider}/start?${query}`;
}

function errorMessage(failure: unknown): string {
  return failure instanceof SignInError
    ? failure.message
    : "That request failed. Try again.";
}

function ErrorLine({ text }: { text: string }) {
  return (
    <p role="alert" className="text-sm leading-6 text-[#b3313b] dark:text-[#f3a5ad]">
      {text}
    </p>
  );
}

function EmailField(props: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
}) {
  return (
    <div>
      <label htmlFor={props.id} className={labelClass}>
        Email address
      </label>
      <input
        id={props.id}
        type="email"
        name="email"
        required
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        autoComplete={props.autoComplete}
        spellCheck={false}
        placeholder="you@company.com"
        className={inputClass}
      />
    </div>
  );
}

const ASK_FOR_RESET_LINK =
  "Forgot your password? Ask an owner or admin of your organization for a password reset link.";
/** An older relaycontrol cannot create reset links: point people to an admin without promising one. */
const ASK_FOR_HELP = "Forgot your password? Ask an owner or admin of your organization for help.";

/**
 * Login answered 403 password_change_required: the password was a temporary
 * one an owner or admin set. The person chooses their own (current + new),
 * which signs them in. No email is involved.
 */
function ChangeTemporaryPasswordForm(props: {
  email: string;
  current: string;
  policy: { min_length: number; max_length: number } | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [current, setCurrent] = useState(props.current);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** Editing a field clears a stale error. */
  const edited = (set: (value: string) => void) => (value: string) => {
    set(value);
    setError("");
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password !== confirm) {
      setError("The new passwords do not match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await signInApi.changeTemporary(props.email, current, password);
      props.onDone();
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" aria-label="Choose your password">
      <p role="status" className={mutedClass}>
        You signed in with a temporary password. Choose your own password to
        continue
        {props.policy
          ? ` (${props.policy.min_length} to ${props.policy.max_length} characters)`
          : ""}
        .
      </p>
      {/* For password managers: which account this password belongs to. */}
      <input type="hidden" name="username" autoComplete="username" value={props.email} readOnly />
      <div>
        <label htmlFor="change-current" className={labelClass}>
          Current password
        </label>
        <input
          id="change-current"
          type="password"
          required
          value={current}
          onChange={(event) => edited(setCurrent)(event.target.value)}
          disabled={busy}
          autoComplete="current-password"
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="change-new" className={labelClass}>
          New password
        </label>
        <input
          id="change-new"
          type="password"
          required
          // No maxLength: the browser counts UTF-16 units and would cut a valid
          // passphrase; relaycontrol counts code points and explains a refusal.
          minLength={props.policy?.min_length}
          value={password}
          onChange={(event) => edited(setPassword)(event.target.value)}
          disabled={busy}
          autoComplete="new-password"
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="change-confirm" className={labelClass}>
          Confirm new password
        </label>
        <input
          id="change-confirm"
          type="password"
          required
          value={confirm}
          onChange={(event) => edited(setConfirm)(event.target.value)}
          disabled={busy}
          autoComplete="new-password"
          className={inputClass}
        />
      </div>
      {error && <ErrorLine text={error} />}
      <button type="submit" disabled={busy} className={`${primaryAction} w-full`}>
        {busy ? "Saving…" : "Set password and sign in"}
      </button>
      <p className={mutedClass}>
        {/* Leaving cannot undo a change already sent, so wait for its answer. */}
        <button type="button" className={linkClass} onClick={props.onCancel} disabled={busy}>
          Back to sign in
        </button>
      </p>
    </form>
  );
}

function PasswordForm(props: {
  target: Target;
  navigate: (url: string) => void;
  primary: boolean;
  /** Register and reset email links (false: SMTP is not configured). */
  selfService: boolean;
  /** relaycontrol serves invite set-password (login-config invite_password_setup). */
  invitePassword: boolean;
  /** Owners and admins can create reset links (login-config password_reset_links). */
  resetLinks: boolean;
  policy: { min_length: number; max_length: number } | null;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** Set when login answered password_change_required. */
  const [mustChange, setMustChange] = useState<{ email: string; current: string } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await signInApi.login(email, password);
      props.navigate(props.target.next);
    } catch (failure) {
      if (failure instanceof SignInError && failure.code === "password_change_required") {
        setMustChange({ email, current: password });
        setPassword("");
        setBusy(false);
        return;
      }
      setError(errorMessage(failure));
      if (failure instanceof SignInError && failure.code === "invalid_credentials")
        setPassword("");
      setBusy(false);
    }
  }

  if (mustChange) {
    return (
      <ChangeTemporaryPasswordForm
        email={mustChange.email}
        current={mustChange.current}
        policy={props.policy}
        onDone={() => props.navigate(props.target.next)}
        onCancel={() => setMustChange(null)}
      />
    );
  }

  // The JSON route takes no invite; relaycontrol's form route redeems it
  // (and handles a temporary password itself).
  const invite = props.target.invite;
  const formProps = invite
    ? { method: "post", action: "/login/password" }
    : { onSubmit: submit };

  return (
    <form {...formProps} className="space-y-4">
      {invite && (
        <>
          <input type="hidden" name="next" value={props.target.next} />
          <input type="hidden" name="invite" value={invite} />
        </>
      )}
      <EmailField
        id="sign-in-email"
        value={email}
        onChange={setEmail}
        autoComplete="username"
      />
      <div>
        <label htmlFor="sign-in-password" className={labelClass}>
          Password
        </label>
        <input
          id="sign-in-password"
          type="password"
          name="password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          className={inputClass}
        />
      </div>
      {error && <ErrorLine text={error} />}
      <button
        type="submit"
        disabled={busy}
        className={`${props.primary ? primaryAction : secondaryAction} w-full`}
      >
        {busy ? "Signing in…" : "Sign in with password"}
      </button>
      {props.selfService ? (
        <p className={`${mutedClass} flex flex-wrap justify-between gap-x-4`}>
          <a href={viewHref("forgot-password", props.target)} className={linkClass}>
            Forgot password?
          </a>
          <a href={viewHref("register", props.target)} className={linkClass}>
            Create a password
          </a>
        </p>
      ) : (
        <p className={mutedClass}>
          {props.resetLinks ? ASK_FOR_RESET_LINK : ASK_FOR_HELP}
          {invite && props.invitePassword && (
            <>
              {" "}
              <a href={viewHref("register", props.target)} className={linkClass}>
                New here? Choose a password
              </a>
            </>
          )}
        </p>
      )}
    </form>
  );
}

/** A native POST: relaycontrol renders the "check your email" page itself. */
function EmailLinkForm({ target }: { target: Target }) {
  const [email, setEmail] = useState("");
  return (
    <form method="post" action="/login/email" className="space-y-4">
      <input type="hidden" name="next" value={target.next} />
      {target.invite && (
        <input type="hidden" name="invite" value={target.invite} />
      )}
      <EmailField
        id="email-link-email"
        value={email}
        onChange={setEmail}
        autoComplete="email"
      />
      <button type="submit" className={`${secondaryAction} w-full`}>
        Email me a sign-in link
      </button>
    </form>
  );
}

function Divider() {
  return (
    <div className="my-5 flex items-center gap-3 text-xs text-[#4b5563] dark:text-[#a9bdce]">
      <span className="flex-1 border-t border-[#d7e0e8] dark:border-[#30485e]" />
      or
      <span className="flex-1 border-t border-[#d7e0e8] dark:border-[#30485e]" />
    </div>
  );
}

function SignInMethods(props: {
  config: LoginConfig;
  target: Target;
  navigate: (url: string) => void;
}) {
  const { config, target } = props;
  const emailLink = config.methods.includes("email_link");
  const microsoft = config.microsoft ?? null;
  return (
    <>
      {config.oidc && (
        <>
          <a href={providerHref("oidc", target)} className={`${primaryAction} w-full`}>
            Continue with {config.oidc.displayName}
          </a>
          <Divider />
        </>
      )}
      {microsoft && (
        <>
          <a
            href={providerHref("microsoft", target)}
            className={`${config.oidc ? secondaryAction : primaryAction} w-full`}
          >
            Continue with {microsoft.displayName}
          </a>
          <Divider />
        </>
      )}
      <PasswordForm
        target={target}
        navigate={props.navigate}
        primary={!config.oidc && !microsoft}
        selfService={config.password_self_service !== false}
        invitePassword={config.invite_password_setup === true}
        resetLinks={config.password_reset_links === true}
        policy={config.password_policy}
      />
      {emailLink && (
        <>
          <Divider />
          <EmailLinkForm target={target} />
        </>
      )}
    </>
  );
}

/** Register and reset share a shape: one address, then the same neutral answer. */
function RequestLinkForm(props: {
  submitLabel: string;
  sentText: string;
  children?: ReactNode;
  send: (email: string) => Promise<void>;
  backHref: string;
}) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await props.send(email);
      setSent(true);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  if (sent)
    return (
      <div className="space-y-4">
        <p role="status" className="text-sm leading-6 text-[#111827] dark:text-[#e8f0f7]">
          {props.sentText}
        </p>
        <a href={props.backHref} className={linkClass}>
          Back to sign in
        </a>
      </div>
    );

  return (
    <form onSubmit={submit} className="space-y-4">
      {props.children}
      <EmailField
        id="request-link-email"
        value={email}
        onChange={setEmail}
        autoComplete="email"
      />
      {error && <ErrorLine text={error} />}
      <button
        type="submit"
        disabled={busy}
        className={`${primaryAction} w-full`}
      >
        {busy ? "Sending…" : props.submitLabel}
      </button>
      <p className={mutedClass}>
        <a href={props.backHref} className={linkClass}>
          Back to sign in
        </a>
      </p>
    </form>
  );
}

/**
 * The first password from an invite link: no email is involved, so it works
 * whether or not this install can send mail. relaycontrol checks that the
 * address is the invited one, has no password yet, and spends the invite.
 */
function InvitePasswordForm(props: {
  target: Target & { invite: string };
  navigate: (url: string) => void;
  minLength: number | null;
  maxLength: number | null;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** Editing a field clears a stale error. */
  const edited = (set: (value: string) => void) => (value: string) => {
    set(value);
    setError("");
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await signInApi.acceptInvite(props.target.invite, email, password);
      props.navigate(props.target.next);
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className={mutedClass}>
        Enter the address you were invited with and choose a password
        {props.minLength && props.maxLength
          ? ` of ${props.minLength} to ${props.maxLength} characters`
          : props.minLength
            ? ` of at least ${props.minLength} characters`
            : ""}
        .
        The invite link works once.
      </p>
      <EmailField
        id="invite-email"
        value={email}
        onChange={edited(setEmail)}
        autoComplete="username"
      />
      <div>
        <label htmlFor="invite-password" className={labelClass}>
          New password
        </label>
        <input
          id="invite-password"
          type="password"
          name="password"
          required
          minLength={props.minLength ?? undefined}
          // No maxLength: the browser counts UTF-16 units and would cut a valid
          // passphrase; relaycontrol counts code points and explains a refusal.
          value={password}
          onChange={(event) => edited(setPassword)(event.target.value)}
          autoComplete="new-password"
          className={inputClass}
        />
      </div>
      {error && <ErrorLine text={error} />}
      <button type="submit" disabled={busy} className={`${primaryAction} w-full`}>
        {busy ? "Setting password…" : "Set password and join"}
      </button>
      <p className={mutedClass}>
        <a href={viewHref("sign-in", props.target)} className={linkClass}>
          Already have a password? Sign in
        </a>
      </p>
    </form>
  );
}

/** No email on this install: say who can help instead of offering a dead form. */
function NoEmailNotice(props: { text: string; backHref: string }) {
  return (
    <div className="space-y-4">
      <p role="status" className="text-sm leading-6 text-[#111827] dark:text-[#e8f0f7]">
        {props.text}
      </p>
      <a href={props.backHref} className={linkClass}>
        Back to sign in
      </a>
    </div>
  );
}

/**
 * Self-hosted sign-in when the install offers passwords. Any other install
 * (or a server without the login config) goes straight to relaycontrol's
 * `/login`, which stays the page for every other method and operator sign-in.
 */
export function SignInPage(props: {
  view: SignInView;
  next: string;
  invite: string | null;
  /** Leaves this page; replaceable in tests. */
  navigate?: (url: string) => void;
}) {
  const { view, next, invite, navigate = redirectBrowser } = props;
  const brand = branding();
  const [config, setConfig] = useState<LoginConfig | null>(null);

  useEffect(() => {
    const attempt = new AbortController();
    void fetchLoginConfig(attempt.signal).then((loaded) => {
      if (attempt.signal.aborted) return;
      if (loaded?.methods.includes("password")) setConfig(loaded);
      else navigate(serverLoginHref(next));
    });
    return () => attempt.abort();
  }, [navigate, next]);

  const target = { next, invite };
  const backHref = viewHref("sign-in", target);
  const policy = config?.password_policy;
  const selfService = config?.password_self_service !== false;
  // Only a relaycontrol that says so serves these; an older one keeps the
  // emailed flows exactly as before.
  const invitePassword = config?.invite_password_setup === true;
  const resetLinks = config?.password_reset_links === true;
  const RESET_LINK_HINT = resetLinks
    ? " If no email arrives, ask an owner or admin of your organization for a password reset link."
    : "";
  // With email, an invite still verifies by an emailed link unless the
  // person asks to choose a password now (when the email does not arrive).
  const [inviteDirect, setInviteDirect] = useState(false);
  const logoUrl = config?.logo_url?.startsWith("https://")
    ? config.logo_url
    : null;
  const orgName = config?.org_name?.trim() || null;
  // Co-brand option B, the "for" line: one quiet line, "for <logo> <name>",
  // flush with the Agent Relay mark (or a profile logo), one column below it.
  // Agent Relay stays the product.
  const coBrandPlacement = "col-span-2";
  // The "for" line already names the customer, so the lockup above it is
  // always Agent Relay's. A profile logo (often a combined "Agent Relay for
  // <customer>" image made for the dashboard header) would show the co-brand
  // twice.
  const lockupBrand = logoUrl ? { ...brand, logo: null, custom: false } : brand;

  return (
    <div className="min-h-dvh bg-[#f9fafb] text-[#111827] dark:bg-[#101c29] dark:text-[#e8f0f7]">
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-12 sm:py-16">
        <header className="mb-8 grid w-fit max-w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2.5">
          <a
            href={appPath()}
            aria-label={`${brand.productName} home`}
            className="col-span-2 grid grid-cols-subgrid items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2f6f9f] dark:focus-visible:outline-[#79b8de]"
          >
            <BrandLockup
              brand={lockupBrand}
              markClassName="h-6"
              wordmarkClassName="h-5 [--fg:#111827] dark:[--fg:#e8f0f7]"
              logoClassName="h-6 w-auto max-w-[200px] object-contain object-left"
            />
          </a>
          {logoUrl && (
            <div
              data-slot="co-brand"
              className={`${coBrandPlacement} mt-2.5 flex min-w-0 items-center gap-2 text-[13px] text-[#5b6672] dark:text-[#9fb3c6]`}
            >
              <span>for</span>
              {/* An <img> never runs script inside an SVG. */}
              <img
                src={logoUrl}
                alt={orgName ? "" : "Organization logo"}
                referrerPolicy="no-referrer"
                className="h-4 w-auto max-w-[120px] flex-none object-contain object-left"
              />
              {orgName && (
                <strong className="min-w-0 font-semibold break-words text-[#111827] dark:text-[#e8f0f7]">
                  {orgName}
                </strong>
              )}
            </div>
          )}
        </header>
        <h1 className="mb-6 text-3xl font-semibold tracking-tight">
          {HEADINGS[view]}
        </h1>
        <section className="rounded-xl border border-[#d7e0e8] bg-white p-6 sm:p-8 dark:border-[#30485e] dark:bg-[#182838]">
          {!config && (
            <p role="status" className={mutedClass}>
              Loading…
            </p>
          )}
          {config && view === "sign-in" && (
            <SignInMethods config={config} target={target} navigate={navigate} />
          )}
          {config && view === "register" && invite && invitePassword && (!selfService || inviteDirect) && (
            <InvitePasswordForm
              target={{ next, invite }}
              navigate={navigate}
              minLength={policy?.min_length ?? null}
              maxLength={policy?.max_length ?? null}
            />
          )}
          {config && view === "register" && !selfService && !(invite && invitePassword) && (
            <NoEmailNotice
              text={
                invitePassword
                  ? "This installation can't email sign-up links. Ask an owner or admin of your organization to invite you; the invite link lets you choose your password."
                  : "This installation can't email sign-up links. Ask an owner or admin of your organization to help you sign in."
              }
              backHref={backHref}
            />
          )}
          {config && view === "register" && selfService && !(invite && invitePassword && inviteDirect) && (
            <RequestLinkForm
              key="register"
              submitLabel="Email me a link"
              sentText="If this address can join, we've sent it a link to set your password. The link works once and expires in 1 hour."
              send={(email) => signInApi.register(email, invite)}
              backHref={backHref}
            >
              <p className={mutedClass}>
                We'll email you a link to confirm your address, then you'll
                choose a password
                {policy
                  ? ` of ${policy.min_length} to ${policy.max_length} characters`
                  : ""}
                .
              </p>
            </RequestLinkForm>
          )}
          {config && view === "register" && invite && invitePassword && selfService && !inviteDirect && (
            <p className={`${mutedClass} mt-4`}>
              <button type="button" className={linkClass} onClick={() => setInviteDirect(true)}>
                No email arriving? Choose your password now with this invite
              </button>
            </p>
          )}
          {config && view === "forgot-password" && !selfService && (
            <NoEmailNotice
              text={
                resetLinks
                  ? "This installation can't email reset links. Ask an owner or admin of your organization for a password reset link: you open it and choose a new password yourself."
                  : "This installation can't email reset links. Ask an owner or admin of your organization for help signing in."
              }
              backHref={backHref}
            />
          )}
          {config && view === "forgot-password" && selfService && (
            <RequestLinkForm
              key="forgot-password"
              submitLabel="Email me a reset link"
              sentText={`If that address has a password here, we've sent it a reset link. The link works once and expires in 30 minutes. Changing your password signs you out everywhere.${RESET_LINK_HINT}`}
              send={signInApi.requestReset}
              backHref={backHref}
            />
          )}
        </section>
        {config && view === "sign-in" && (
          <p className={`${mutedClass} mt-6`}>
            <a href={serverLoginHref(next)} className={linkClass}>
              Other sign-in options
            </a>
          </p>
        )}
      </main>
    </div>
  );
}
