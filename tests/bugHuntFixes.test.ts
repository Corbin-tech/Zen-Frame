import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { checkReminders, startReminders } from "../src/lib/notifications";
import { normalizeStoredData } from "../src/lib/storedData";
import { exportBackupWithReport, importBackup } from "../src/lib/storage";
import { setScrollLock } from "../src/lib/scrollLock";
import { initPomoStore } from "../src/stores/pomoStore";
import { initStores } from "../src/stores/todoStore";
import { MAX_MINUTES } from "../src/lib/estimates";

let storageMap: Map<string, string>;
let sessionMap: Map<string, string>;
let toasts: Array<{ title: string; body?: string }>;
let docListeners: Map<string, Array<(...args: any[]) => void>>;

beforeEach(() => {
  storageMap = new Map();
  sessionMap = new Map();
  toasts = [];
  docListeners = new Map();

  globalThis.localStorage = {
    getItem: (key: string) => storageMap.get(key) ?? null,
    setItem: (key: string, value: string) => storageMap.set(key, String(value)),
    removeItem: (key: string) => storageMap.delete(key),
  } as unknown as Storage;

  globalThis.sessionStorage = {
    getItem: (key: string) => sessionMap.get(key) ?? null,
    setItem: (key: string, value: string) => sessionMap.set(key, String(value)),
    removeItem: (key: string) => sessionMap.delete(key),
  } as unknown as Storage;

  vi.stubGlobal("window", {
    addEventListener: vi.fn(),
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    dispatchEvent: (event: { detail?: { title: string; body?: string } }) => {
      if (event?.detail) toasts.push(event.detail);
    },
    matchMedia: () => ({ matches: false }),
    Alpine: { store: vi.fn() }
  });

  vi.stubGlobal("document", {
    hidden: false,
    documentElement: { style: { overflow: "" } },
    addEventListener: (type: string, fn: (...args: any[]) => void) => {
      const list = docListeners.get(type) ?? [];
      list.push(fn);
      docListeners.set(type, list);
    },
    querySelectorAll: () => []
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("remindersSent: 'null' does not throw or kill the reminder loop", () => {
  vi.useFakeTimers();
  localStorage.setItem("remindersSent", "null");
  const alpine = {
    store: (name: string) => {
      if (name === "settings") {
        return {
          notifyEnabled: true,
          notifyBlocks: true,
          notifyBlockLead: 5,
          notifyDue: false,
          notifyWeeklyCheckIn: false,
          notifyPeopleCheckIn: false,
          notifyCloseDay: false
        };
      }
      if (name === "todos") {
        return {
          scheduledItemsOn: () => [],
          openTasks: [],
          isBlockDone: () => false,
          find: () => undefined
        };
      }
      return undefined;
    }
  };
  expect(() => checkReminders(alpine, new Date(2026, 10, 22, 10, 0))).not.toThrow();
  expect(() => startReminders(alpine)).not.toThrow();
});

test("midnight block reminders fire on the previous evening when lead crosses midnight", () => {
  const block = { id: "b1", taskId: "t1", date: "2026-11-23", startTimeMinutes: 0, endTimeMinutes: 30 };
  const alpine = {
    store: (name: string) => {
      if (name === "settings") {
        return {
          notifyEnabled: true,
          notifyBlocks: true,
          notifyBlockLead: 5,
          notifyDue: false,
          notifyWeeklyCheckIn: false,
          notifyPeopleCheckIn: false,
          notifyCloseDay: false
        };
      }
      if (name === "todos") {
        return {
          scheduledItemsOn: (day: string) => (day === "2026-11-23" ? [block] : []),
          openTasks: [],
          isBlockDone: () => false,
          find: (id: string) => (id === "t1" ? { id: "t1", todo: "Midnight release" } : undefined)
        };
      }
      return undefined;
    }
  };

  // 23:55 on 2026-11-22 is 5 minutes before 00:00 on 2026-11-23
  checkReminders(alpine, new Date(2026, 10, 22, 23, 55));
  expect(toasts).toHaveLength(1);
  expect(toasts[0].title).toBe("Starting in 5 min");
  expect(toasts[0].body).toContain("Midnight release");

  // Does not fire a second time
  checkReminders(alpine, new Date(2026, 10, 22, 23, 56));
  expect(toasts).toHaveLength(1);
});

test("duplicate ids are deduplicated during normalization and backup import", () => {
  const todos = normalizeStoredData("todos", [
    { id: "dup", todo: "First" },
    { id: "dup", todo: "Second" },
    { id: "unique", todo: "Third" }
  ]) as Array<{ id: string; todo: string }>;
  expect(todos.map(t => t.todo)).toEqual(["First", "Third"]);

  const skipped = normalizeStoredData("skippedClusters", ["c1", "c1", "c2"]) as string[];
  expect(skipped).toEqual(["c1", "c2"]);
});

test("exportBackupWithReport reports corrupted keys and re-importing preserves them", () => {
  localStorage.setItem("todos", JSON.stringify([{ id: "t1", todo: "Keep me" }]));
  localStorage.setItem("goals", "{not valid json");

  const { json, skipped } = exportBackupWithReport();
  expect(skipped).toEqual(["goals"]);
  expect(JSON.parse(json).skippedKeys).toEqual(["goals"]);

  const result = importBackup(json);
  expect(result.ok).toBe(true);
  // Corrupted key that was omitted from export is preserved rather than deleted
  expect(localStorage.getItem("goals")).toBe("{not valid json");
  expect(JSON.parse(localStorage.getItem("todos")!)[0].todo).toBe("Keep me");
});

test("setEstimate clamps estimates to MAX_MINUTES so values do not change on reload", () => {
  let todosStore: any;
  (window.Alpine as any).store = (name: string, value?: any) => {
    if (name === "todos" && value) todosStore = value;
    return todosStore;
  };
  initStores();
  const id = todosStore.addTodo("Big project");
  todosStore.setEstimate(id, 1440);
  expect(todosStore.find(id).estimateMinutes).toBe(MAX_MINUTES);
});

test("startFocus while breathing does not clobber breathingRestore and preserves it on task switch", () => {
  vi.useFakeTimers();
  const settings = { pomoBreathingStart: true };
  (window.Alpine as any).store = (name: string) => (name === "settings" ? settings : undefined);
  const pomo = initPomoStore();
  pomo.init();

  pomo.startFocus("task-a");
  expect(pomo.isBreathing).toBe(true);
  const originalRestore = pomo.breathingRestore;

  // Calling startFocus again for the same task during breathing is a no-op
  pomo.startFocus("task-a");
  expect(pomo.breathingRestore).toBe(originalRestore);

  // Switching to task-b while breathing preserves the original restore snapshot
  pomo.startFocus("task-b");
  expect(pomo.isBreathing).toBe(true);
  expect(pomo.selectedTaskId).toBe("task-b");
  expect(pomo.breathingRestore).toBe(originalRestore);
});

test("hidden-tab pomo reconciles immediately on visibilitychange", () => {
  vi.useFakeTimers();
  const settings = { pomoBreathingStart: false, playAlarm: vi.fn() };
  (window.Alpine as any).store = (name: string) => (name === "settings" ? settings : undefined);
  const pomo = initPomoStore();
  pomo.init();

  pomo.startTimer({ skipBreathing: true });
  expect(pomo.isRunning).toBe(true);
  const endsAt = pomo.endsAt!;

  // Simulate system clock jumping past endsAt while tab was hidden
  vi.setSystemTime(endsAt + 1000);
  const listeners = docListeners.get("visibilitychange") ?? [];
  for (const fn of listeners) fn();

  expect(pomo.isRunning).toBe(false);
  expect(pomo.isBreak).toBe(true);
});

test("setScrollLock reference-counts across multiple modals", () => {
  setScrollLock("settings", true);
  expect(document.documentElement.style.overflow).toBe("hidden");
  setScrollLock("feedback", true);
  setScrollLock("settings", false);
  expect(document.documentElement.style.overflow).toBe("hidden");
  setScrollLock("feedback", false);
  expect(document.documentElement.style.overflow).toBe("");
});
