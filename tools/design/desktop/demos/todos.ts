// Demo 3: Ana's to-dos as a small store – starting one with an agent takes it off the list
import { useSyncExternalStore } from "react";
import { DEMO_TODOS, type Todo } from "./todos-data";

let todos: Todo[] = [...DEMO_TODOS];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const useTodos = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => todos,
  );
export const removeTodo = (id: string) => {
  todos = todos.filter((t) => t.id !== id);
  emit();
};
export const resetTodos = () => {
  todos = [...DEMO_TODOS];
  emit();
};

/** The session prepared for infra-retries (a teammate's slot, so it isn't in Ana's list until it starts) */
export const retries = { id: "" };
