import { useEffect, type ReactNode } from "react";
import { useProductCapabilities } from "../../features/product-capabilities";
import { Button } from "../../shell/ui";

/** Nothing inside mounts or asks for a share until the server offers shares. */
export function SharesGate({
  className = "",
  loading,
  onSignedOut,
  children,
}: {
  /** For the messages shown in place of the children. */
  className?: string;
  loading: ReactNode;
  onSignedOut: () => void;
  children: ReactNode;
}) {
  const { status, capabilities, reload } = useProductCapabilities();
  useEffect(() => {
    if (status === "signed-out") onSignedOut();
  }, [status, onSignedOut]);
  if (status === "loading") return loading;
  if (status === "signed-out") return null;
  if (status === "ready" && capabilities.session_shares) return children;
  return status === "ready" ? (
    <p className={`text-sm text-muted-foreground ${className}`}>Shared sessions aren’t available here.</p>
  ) : (
    <div className={`flex flex-wrap items-center gap-3 text-sm ${className}`}>
      <p role="alert">Couldn’t check whether shared sessions are available.</p>
      <Button variant="outline" size="sm" onClick={reload}>
        Retry
      </Button>
    </div>
  );
}
