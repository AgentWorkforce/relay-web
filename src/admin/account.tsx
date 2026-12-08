// Settings > Account: the signed-in person changes their own password
// (current + new). No email is involved, so it works on an install without
// working SMTP. Other sessions are signed out; this one stays.
import { useState, type FormEvent } from "react";
import { adminApi, ApiError } from "./api";
import type { SignInMethods } from "./contracts";
import { message, useLoad } from "./use-load";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "../shell/ui";

function failureText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "invalid_credentials") return "That is not your current password.";
    if (error.code === "no_password")
      return "Your account has no password yet (you sign in another way). Ask an owner or admin for a password reset link to set one.";
  }
  return message(error);
}

export function AccountSection(props: { email?: string | null }) {
  // A failed read is an error with a retry, not "unsupported".
  const methods = useLoad<SignInMethods>((signal) => adminApi.signInMethods(signal));
  const loading = methods.data === null && !methods.error;
  const known = methods.data;
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setDone(false);
    if (password !== confirm) {
      setFailure("The new passwords do not match.");
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      await adminApi.changePassword(current, password);
      setCurrent("");
      setPassword("");
      setConfirm("");
      setDone(true);
    } catch (error) {
      setFailure(failureText(error));
    } finally {
      setBusy(false);
    }
  }

  const available = known?.passwordChange === true;
  return (
    <Card aria-labelledby="account-password-title">
      <CardHeader>
        <CardTitle id="account-password-title">Password</CardTitle>
        <CardDescription>
          {props.email ? (
            <>
              You sign in as <strong>{props.email}</strong>.
            </>
          ) : (
            "Change the password you sign in with."
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {loading && (
          <p className="text-sm text-muted-foreground" role="status">
            Loading…
          </p>
        )}
        {methods.error && (
          <p role="alert" className="text-sm text-[var(--status-danger)]">
            Could not check how you sign in: {message(methods.error)}{" "}
            <Button variant="outline" size="sm" onClick={methods.reload}>
              Try again
            </Button>
          </p>
        )}
        {known && !available && (
          <p className="text-sm text-muted-foreground">
            {known?.password === false
              ? "Password sign-in is turned off on this installation."
              : "This installation does not support changing your password here yet."}
          </p>
        )}
        {done && (
          <p
            role="status"
            className="rounded-md border border-[var(--status-success)] bg-[var(--status-success-soft)] p-3 text-sm"
          >
            Password changed. Your other sessions were signed out; this one stays signed in.
          </p>
        )}
        {failure && (
          <p
            role="alert"
            className="rounded-md border border-[var(--status-danger)] bg-[var(--status-danger-soft)] p-3 text-sm text-[var(--status-danger)]"
          >
            {failure}
          </p>
        )}
        {available && (
          <form
            className="flex max-w-md flex-col gap-3"
            aria-label="Change password"
            onSubmit={(event) => void submit(event)}
          >
            {/* For password managers: which account this password belongs to. */}
            {props.email && (
              <input type="hidden" name="username" autoComplete="username" value={props.email} readOnly />
            )}
            <label className="flex flex-col gap-1 text-sm">
              Current password
              <Input
                type="password"
                required
                autoComplete="current-password"
                value={current}
                onChange={(event) => setCurrent(event.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              New password
              <Input
                type="password"
                required
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Confirm new password
              <Input
                type="password"
                required
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
              />
            </label>
            <p className="text-xs text-muted-foreground">
              Changing your password signs you out everywhere else. No email is needed.
            </p>
            <div>
              <Button type="submit" disabled={busy || !current || !password || !confirm}>
                {busy ? "Changing…" : "Change password"}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
