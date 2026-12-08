import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createId } from "../src/lib/id";
import { isDateKey, isMonthKey, isTimeValue, toTimeValue, weekOf } from "../src/lib/dates";
import { playAlarmSound } from "../src/lib/sounds";
import { checkReminders, notify, permission } from "../src/lib/notifications";
import { exportBackupWithReport, importBackup, loadJson } from "../src/lib/storage";
import { sanitizeTodoHierarchy } from "../src/lib/storedData";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("createId", () => {
  test("returns UUID when crypto.randomUUID exists and falls back safely when absent", () => {
    const nativeId = createId();
    expect(nativeId).toMatch(/^[0-9a-f-]{36}$/i);

    vi.stubGlobal("crypto", {
      getRandomValues: (arr: Uint8Array) => {
        for (let i = 0; i < arr.length; i++) arr[i] = i + 1;
        return arr;
      }
    });
    const fallbackId = createId();
    expect(fallbackId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

    vi.stubGlobal("crypto", undefined);
    expect(createId().length).toBeGreaterThan(8);
  });
});

describe("strict date/time/month validators", () => {
  test("rejects impossible calendar dates, invalid months, and out-of-range times", () => {
    expect(isDateKey("2026-02-28")).toBe(true);
    expect(isDateKey("2026-02-29")).toBe(false);
    expect(isDateKey("2024-02-29")).toBe(true);
    expect(isDateKey("2026-02-31")).toBe(false);
    expect(isDateKey("2026-99-99")).toBe(false);
    expect(isDateKey("bad-week")).toBe(false);

    expect(isMonthKey("2026-01")).toBe(true);
    expect(isMonthKey("2026-12")).toBe(true);
    expect(isMonthKey("2026-00")).toBe(false);
    expect(isMonthKey("2026-13")).toBe(false);
    expect(isMonthKey("2026-99")).toBe(false);

    expect(isTimeValue("00:00")).toBe(true);
    expect(isTimeValue("23:59")).toBe(true);
    expect(isTimeValue("24:00")).toBe(false);
    expect(isTimeValue("99:99")).toBe(false);

    expect(toTimeValue(-120)).toBe("00:00");
    expect(toTimeValue(1500)).toBe("24:00");
    expect(weekOf("2026-03-08")).toBe("2026-03-02");
  });
});

describe("resilient AudioContext and Notification wrappers", () => {
  test("playAlarmSound never throws when AudioContext constructor throws or volume is NaN", () => {
    vi.stubGlobal("AudioContext", function ThrowingAudioContext() {
      throw new Error("Audio blocked");
    });
    expect(() => playAlarmSound("classic", 0.7)).not.toThrow();
    expect(() => playAlarmSound("chime", Number.NaN)).not.toThrow();
  });

  test("notify catches Illegal constructor on Android Chrome and checkReminders marks sent before notify", () => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, String(value)); },
      removeItem: (key: string) => { data.delete(key); }
    });
    const toasts: unknown[] = [];
    vi.stubGlobal("window", {
      Notification: class ThrowingNotification {
        static permission = "granted";
        constructor() {
          throw new TypeError("Illegal constructor");
        }
      },
      dispatchEvent: (event: CustomEvent) => { toasts.push(event.detail); }
    });
    vi.stubGlobal("Notification", (window as unknown as { Notification: unknown }).Notification);

    expect(permission()).toBe("granted");
    const alpine = {
      store: (name: string) => {
        if (name === "settings") {
          return { notifyEnabled: true, notifyDue: true, notifyDueTime: "09:00", notifyBlocks: false, notifyWeeklyCheckIn: false, notifyPeopleCheckIn: false, notifyCloseDay: false };
        }
        if (name === "todos") {
          return { openTasks: [{ id: "t1", dueDate: "2026-03-02" }], scheduledItemsOn: () => [] };
        }
        return {};
      }
    };

    expect(() => notify(alpine, "due", "Title", "Body")).not.toThrow();
    expect(toasts).toHaveLength(1);

    // Calling checkReminders twice on the same day only fires once even when Notification throws
    checkReminders(alpine, new Date(2026, 2, 2, 10, 0));
    checkReminders(alpine, new Date(2026, 2, 2, 10, 5));
    expect(toasts).toHaveLength(2);
  });
});

describe("hardened storage & schema sanitization", () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, String(value)); },
      removeItem: (key: string) => { data.delete(key); }
    } as Storage;
  });

  test("importBackup sanitizes settings, rejects invalid dates/wins/checkIns, and clears remindersSent", () => {
    localStorage.setItem("remindersSent", JSON.stringify({ "due:2026-03-02": "2026-03-02" }));
    const payload = {
      app: "zen-frame",
      version: 1,
      data: {
        settings: {
          accent: "javascript:alert(1)",
          font: "../../evil",
          textSize: "999px",
          notifyDueTime: "99:99",
          lastClosedDay: "2026-02-31",
          recapSeenMonths: ["2026-03", "2026-99"],
          alarmVolume: 99,
          unknownField: "strip"
        },
        wins: [
          { id: "w-bad", date: "not-a-date", text: "Bad" },
          { id: "w-good", date: "2026-03-02", text: "Good" }
        ],
        checkIns: {
          "bad-week": { week: "bad-week", energy: 3 },
          "2026-02-31": { week: "2026-02-31", energy: 3 },
          "2026-03-02": { week: "2026-03-02", energy: 999 }
        },
        planning: {
          availability: [
            { id: "bad", weekdays: [1], start: -30, end: 1500 },
            { id: "ok", weekdays: [1], start: 540, end: 660 }
          ],
          duration: 0.01,
          gap: 10
        }
      }
    };

    const result = importBackup(JSON.stringify(payload));
    expect(result.ok).toBe(true);
    expect(localStorage.getItem("remindersSent")).toBe(null);
    expect(JSON.parse(localStorage.getItem("settings")!)).toEqual({
      recapSeenMonths: ["2026-03"],
      alarmVolume: 1
    });
    expect(JSON.parse(localStorage.getItem("wins")!).map((w: { id: string }) => w.id)).toEqual(["w-good"]);
    expect(Object.keys(JSON.parse(localStorage.getItem("checkIns")!))).toEqual(["2026-03-02"]);
    expect(JSON.parse(localStorage.getItem("checkIns")!)["2026-03-02"].energy).toBe(5);
    expect(JSON.parse(localStorage.getItem("planning")!)).toEqual({
      availability: [{ id: "ok", weekdays: [1], start: 540, end: 660 }],
      duration: 45,
      gap: 10
    });
  });

  test("sanitizeTodoHierarchy unorphans tasks with deleted clusters and keeps clusters open/top-level", () => {
    const cleaned = sanitizeTodoHierarchy([
      { id: "c1", todo: "Work", completed: true, isCluster: true, isPinned: false, parentId: "missing", createdAt: "2026-03-02T10:00:00.000Z" },
      { id: "t1", todo: "In Work", completed: false, isCluster: false, isPinned: false, parentId: "c1", createdAt: "2026-03-02T10:00:00.000Z" },
      { id: "t2", todo: "Orphan", completed: false, isCluster: false, isPinned: false, parentId: "deleted-cluster", createdAt: "2026-03-02T10:00:00.000Z" }
    ]);
    expect(cleaned[0]).toMatchObject({ id: "c1", completed: false, parentId: null });
    expect(cleaned[1].parentId).toBe("c1");
    expect(cleaned[2].parentId).toBeNull();
  });

  test("exportBackupWithReport and importBackup handle SecurityError on localStorage.getItem", () => {
    globalThis.localStorage = {
      getItem: () => { throw new Error("SecurityError"); },
      setItem: () => { throw new Error("SecurityError"); },
      removeItem: () => { throw new Error("SecurityError"); }
    } as unknown as Storage;

    const exported = exportBackupWithReport();
    expect(exported.skipped.length).toBeGreaterThan(0);
    expect(importBackup(JSON.stringify({ app: "zen-frame", version: 1, data: { todos: [] } }))).toEqual({
      ok: false,
      error: "Your browser storage is unavailable. Nothing was restored."
    });
    expect(loadJson("todos", [])).toEqual([]);
  });
});
