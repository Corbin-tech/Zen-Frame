import { isElementVisible } from "./dom";
import { SLOT_MINUTES } from "./timeline";

// Time estimates: totals for a cluster, a buffer for time blindness, and rounding to the
// schedule grid.

export const MAX_MINUTES = 8 * 60;

// A whole number of minutes between 1 and MAX_MINUTES, or null
export function cleanMinutes(value: unknown): number | null {
  const minutes = typeof value === "number" ? value : typeof value === "string" ? Number.parseFloat(value) : NaN;
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  return Math.min(MAX_MINUTES, Math.max(1, Math.round(minutes)));
}

export interface Estimated {
  estimateMinutes?: number | null;
  completed?: boolean;
}

// Minutes left in a group of tasks. Tasks with no estimate are counted, not guessed.
export function totalEstimate(tasks: Estimated[]): { minutes: number; unestimated: number } {
  let minutes = 0;
  let unestimated = 0;
  for (const task of tasks) {
    if (task.completed) continue;
    if (task.estimateMinutes) minutes += task.estimateMinutes;
    else unestimated += 1;
  }
  return { minutes, unestimated };
}

// Human-readable duration in hours/minutes: "30 min", "1 hr", "2 hr 15 min", or "" for 0.
export function formatEstimateDuration(minutes?: number | null): string {
  if (!minutes || minutes <= 0) return "";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours} hr` : "", rest ? `${rest} min` : ""].filter(Boolean).join(" ");
}

export function estimateLabel(minutes?: number | null): string {
  const duration = formatEstimateDuration(minutes);
  return duration ? `About ${duration}` : "No estimate yet";
}

export function totalLabel(tasks: Estimated[]): string {
  const { minutes, unestimated } = totalEstimate(tasks);
  const base = estimateLabel(minutes);
  return unestimated ? `${base} · ${unestimated} not estimated` : base;
}

// Estimate-only label for tight header chips: "~2 hr 15 min" with no "About" and no
// "not estimated" tail (unestimated tasks carry their own add-controls row by row).
// Empty when nothing in the list is estimated, so callers can drop the segment.
export function chipEstimateLabel(tasks: Estimated[]): string {
  const { minutes } = totalEstimate(tasks);
  const duration = formatEstimateDuration(minutes);
  return duration ? `~${duration}` : "";
}

export function estimatePicker() {
  return {
    open: false,
    editing: false,
    minutes: null as number | null,

    get saveMinutes() {
      return Number.isSafeInteger(this.minutes) ? cleanMinutes(this.minutes) : null;
    },

    startEditing(minutes: number | null) {
      this.minutes = minutes;
      this.editing = true;
    },

    close() {
      this.open = false;
      this.editing = false;
    },

    restoreFocus(root: HTMLElement | null | undefined, chip: HTMLElement | null | undefined) {
      if (isElementVisible(chip)) {
        chip?.focus();
        return;
      }
      const row = root?.closest<HTMLElement>(".task-item");
      const overflow = row?.querySelector<HTMLElement>("[data-row-overflow]");
      if (isElementVisible(overflow)) overflow?.focus();
      else if (isElementVisible(row)) row?.focus();
    }
  };
}

// The block length the schedule should suggest: estimate × buffer, rounded up to the grid
export function blockMinutes(estimate: number, buffer = 1, fallback = 45): number {
  const minutes = estimate > 0 ? estimate * buffer : fallback;
  return Math.max(SLOT_MINUTES, Math.ceil(minutes / SLOT_MINUTES) * SLOT_MINUTES);
}
