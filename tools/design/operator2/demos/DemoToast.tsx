// The demo's one toast: a short confirmation at the bottom, gone after a few seconds (./tasks-data.ts sets it)
import { Check } from "lucide-react";
import { useDemoTasks } from "./tasks-data";
import "./tasks.css";

export function DemoToast() {
  const { toast } = useDemoTasks();
  // The live region is always there, so a screen reader hears each new toast; it shows only while it has one
  return (
    <div className="dt-toast-region" role="status" aria-live="polite">
      {toast && (
        <div key={toast.id} className="dt-toast">
          <Check size={14} aria-hidden="true" />
          {toast.text}
        </div>
      )}
    </div>
  );
}
