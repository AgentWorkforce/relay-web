// The demo's one toast: a short confirmation at the bottom, gone after a few seconds (./tasks-data.ts sets it)
import { Check } from "lucide-react";
import { useDemoTasks } from "./tasks-data";
import "./tasks.css";

export function DemoToast() {
  const { toast } = useDemoTasks();
  if (!toast) return null;
  return (
    <div key={toast.id} className="dt-toast" role="status">
      <Check size={14} aria-hidden="true" />
      {toast.text}
    </div>
  );
}
