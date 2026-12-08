import { toDateKey } from "../lib/dates";

// Single shared reactive calendar-day clock so midnight rollovers and wake-from-sleep
// immediately refresh due labels, Big 3 focus stars, week bounds, and "today" summaries.
export function initClockStore() {
  return {
    now: new Date(),
    todayKey: toDateKey(),
    timer: null as ReturnType<typeof setInterval> | null,

    refresh(): void {
      const current = new Date();
      this.now = current;
      const key = toDateKey(current);
      if (key !== this.todayKey) this.todayKey = key;
    },

    init(): void {
      this.refresh();
      if (typeof window === "undefined") return;
      if (this.timer) clearInterval(this.timer);
      this.timer = setInterval(() => this.refresh(), 60 * 1000);
      window.addEventListener("pageshow", () => this.refresh());
      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", () => {
          if (!document.hidden) this.refresh();
        });
      }
    }
  };
}
