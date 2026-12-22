import { Skeleton } from "../shell/ui";

/** Hosted dashboard/sessions/loading.tsx: table-shaped skeleton rows. */
export function SessionsSkeleton({ label = "Loading sessions…" }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-4">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-10 w-full" />
      <div className="flex flex-col gap-2">
        {Array.from({ length: 8 }, (_, row) => (
          <Skeleton key={row} className="h-14 w-full" />
        ))}
      </div>
    </div>
  );
}
