// Shared DOM visibility, keyboard-guard, and safe selector helpers.
// Prevents Safari < 17.4 checkVisibility() TypeErrors and unescaped CSS selector issues.

const TYPING_SELECTOR = 'input, textarea, select, [contenteditable], [contenteditable="true"]';

export function isElementVisible(el: Element | null | undefined): boolean {
  if (!el || el.isConnected === false) return false;
  if (typeof (el as Element & { checkVisibility?: () => boolean }).checkVisibility === "function") {
    return (el as Element & { checkVisibility: () => boolean }).checkVisibility();
  }
  if (typeof el.getClientRects !== "function" || el.getClientRects().length === 0) return false;
  if (typeof getComputedStyle === "function") {
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.visibility === "collapse" || style.display === "none") return false;
  }
  return true;
}

export function isFocusableActiveElement(el: Element | null | undefined): el is HTMLElement {
  if (!el || typeof document === "undefined") return false;
  return el !== document.body && el !== document.documentElement && isElementVisible(el);
}

export function hasOpenDialog(): boolean {
  if (typeof document === "undefined") return false;
  return Array.from(document.querySelectorAll("[role='dialog']")).some((dialog) => isElementVisible(dialog));
}

export function isTypingTarget(target: EventTarget | null | undefined, selector: string = TYPING_SELECTOR): boolean {
  const el = target as { closest?: (s: string) => Element | null } | null | undefined;
  if (!el || typeof el.closest !== "function") return false;
  return Boolean(el.closest(selector));
}

export function safeShowPicker(input: HTMLInputElement | null | undefined): void {
  if (!input) return;
  try {
    if (typeof input.showPicker === "function") {
      input.showPicker();
      return;
    }
  } catch {
    // Fall back to focusing when user activation was lost or showPicker is unsupported
  }
  input.focus();
}

export function findByAttr<T extends Element = HTMLElement>(
  root: ParentNode | null | undefined,
  selector: string,
  attr: string,
  value: string
): T | null {
  if (!root) return null;
  for (const el of root.querySelectorAll<T>(selector)) {
    if (el.getAttribute(attr) === value) return el;
  }
  return null;
}
