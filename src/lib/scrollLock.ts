// Locks background page scroll while one or more modal dialogs are open.
// Tracks active modal names in a Set so switching overlays never leaks or unlocks early.
const activeLocks = new Set<string>();

export function setScrollLock(name: string, locked: boolean): void {
  if (typeof document === "undefined") return;
  if (locked) activeLocks.add(name);
  else activeLocks.delete(name);
  document.documentElement.style.overflow = activeLocks.size > 0 ? "hidden" : "";
}
