const focusableSelector = 'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]:not([contenteditable="false"])';

export function focusableElements(root: HTMLElement) {
    const elements = root.matches(focusableSelector) ? [root] : [];
    elements.push(...root.querySelectorAll<HTMLElement>(focusableSelector));
    return elements.filter(element => {
        if (element.tabIndex < 0 || element.matches(':disabled') || !element.getClientRects().length) return false;
        if (typeof element.closest === 'function' && element.closest('[inert]')) return false;
        if (typeof getComputedStyle === 'function' && element instanceof Element) {
            const style = getComputedStyle(element);
            if (style.visibility === 'hidden' || style.visibility === 'collapse') return false;
        }
        return true;
    });
}

export function whenVisible(element: HTMLElement, callback: () => void, maxFrames = 30) {
    const check = (remaining: number) => {
        if (!element.isConnected || remaining <= 0) return;
        const visible = element.checkVisibility?.() ?? element.getClientRects().length > 0;
        if (visible) {
            callback();
            return;
        }
        requestAnimationFrame(() => check(remaining - 1));
    };
    requestAnimationFrame(() => check(maxFrames));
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
