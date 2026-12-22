// The line between the task panel and the content, draggable like the sidebar's edge: drag to resize,
// double-click to reset, arrow keys when focused. The line itself only shows while hovering or dragging.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function PanelResizer({
  value,
  min,
  max,
  initial,
  onChange,
  label = "Resize task panel",
  edge = "end",
}: {
  value: number;
  min: number;
  max: number;
  initial: number;
  onChange: (width: number) => void;
  /** What screen readers call it; the task panel by default */
  label?: string;
  /** Which edge of its panel it sits on: "end" (a left panel, the default) grows to the right; "start" (a
      right panel, like the chats' thread) grows to the left */
  edge?: "start" | "end";
}) {
  const dir = edge === "start" ? -1 : 1;
  const start = useRef<{ x: number; width: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    start.current = { x: e.clientX, width: value };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
    setDragging(true);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const s = start.current;
    if (s) onChange(clamp(Math.round(s.width + dir * (e.clientX - s.x)), min, max));
  };
  const up = () => {
    start.current = null;
    setDragging(false);
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 48 : 16;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      onChange(clamp(value + dir * (e.key === "ArrowRight" ? step : -step), min, max));
    }
  };
  return (
    <div
      className="v2s-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      data-dragging={dragging || undefined}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onLostPointerCapture={up}
      onDoubleClick={() => onChange(initial)}
      onKeyDown={key}
    />
  );
}
