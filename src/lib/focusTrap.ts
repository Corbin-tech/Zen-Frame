const focusableSelector = 'a[href], button, input, select, textarea, [tabindex]';

export function focusableElements(root: HTMLElement) {
    const elements = root.matches(focusableSelector) ? [root] : [];
    elements.push(...root.querySelectorAll<HTMLElement>(focusableSelector));
    return elements.filter(element => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length);
}

export function trapFocus(event: KeyboardEvent, panel: HTMLElement) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const focusable = focusableElements(panel);
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (!first) return;
    const active = document.activeElement;
    if (!panel.contains(active) || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
    }
}
