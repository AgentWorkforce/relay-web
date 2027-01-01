/** Puts `value` on the clipboard; false when there is none (plain HTTP) or it is refused. */
export async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}
