import { afterEach, describe, expect, test, vi } from "vitest";
import { mergeLists } from "../src/lib/mergeLists";
import { parseQuickAdd } from "../src/lib/quickAddParse";
import { resolveQuickAddTask } from "../src/lib/taskFilters";
import { initGoalsStore, MINDFUL_PROMPTS, mindfulPromptForWeek } from "../src/stores/goalsStore";
import { initPomoStore } from "../src/stores/pomoStore";
import { initSettingsStore } from "../src/stores/settingsStore";
import { initTodoStore, type ScheduledItem, type Todo } from "../src/stores/todoStore";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function makeStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => { data.set(key, value); }),
    removeItem: vi.fn((key: string) => { data.delete(key); })
  };
}

describe("Wave 2: mergeLists reorder preservation", () => {
  test("preserves local reorder when remote adds a new item without reordering base items", () => {
    const base = [{ id: "a", v: 1 }, { id: "b", v: 1 }, { id: "c", v: 1 }];
    const local = [{ id: "c", v: 1 }, { id: "a", v: 1 }, { id: "b", v: 1 }];
    const remote = [{ id: "a", v: 2 }, { id: "b", v: 1 }, { id: "c", v: 1 }, { id: "d", v: 1 }];
    const result = mergeLists(base, local, remote, item => item.id);
    expect(result.map(i => i.id)).toEqual(["c", "a", "b", "d"]);
    expect(result.find(i => i.id === "a")?.v).toBe(2);
  });

  test("preserves remote reorder when local did not reorder", () => {
    const base = [{ id: "a", v: 1 }, { id: "b", v: 1 }];
    const local = [{ id: "a", v: 1 }, { id: "b", v: 1 }];
    const remote = [{ id: "b", v: 1 }, { id: "a", v: 1 }];
    const result = mergeLists(base, local, remote, item => item.id);
    expect(result.map(i => i.id)).toEqual(["b", "a"]);
  });
});

describe("Wave 2: pomoStore hardening and flexible focus", () => {
  test("completeTimer logs session, advances phase, and reports the finished phase even if alarm throws", () => {
    vi.useFakeTimers();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const storage = makeStorage();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("sessionStorage", storage);
    const notify = vi.fn();
    const settings = {
      playAlarm: vi.fn(() => { throw new Error("AudioContext failed"); }),
      pomoAutoStartBreak: false,
      pomoAutoStartFocus: false
    };
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
      notify,
      Alpine: { store: (name: string) => name === "settings" ? settings : {} }
    });
    vi.stubGlobal("CustomEvent", class { detail: unknown; constructor(_t: string, i?: { detail?: unknown }) { this.detail = i?.detail; } });
    vi.stubGlobal("document", { addEventListener: vi.fn(), hidden: false });

    const store = initPomoStore();
    store.startTimer();
    store.completeTimer(Date.now(), true);

    expect(store.sessions).toHaveLength(1);
    expect(store.sessions[0].minutes).toBe(25);
    expect(store.isBreak).toBe(true);
    expect(store.isRunning).toBe(false);
    expect(store.cycle).toBe(1);
    expect(error).toHaveBeenCalled();

    // When playAlarm does not throw, notify receives the phase that just finished ("break", not "focus")
    settings.playAlarm.mockImplementation(() => {});
    store.startTimer();
    store.completeTimer(Date.now() + 60_000, true);
    expect(notify).toHaveBeenCalledWith("timer", "Timer complete", "Your break session is complete.");
    expect(store.isBreak).toBe(false);
  });

  test("RunningTimer persists totalTime across reload even if custom duration changed elsewhere", () => {
    vi.useFakeTimers();
    const storage = makeStorage();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("sessionStorage", storage);
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
      Alpine: { store: () => ({}) }
    });
    vi.stubGlobal("document", { addEventListener: vi.fn(), hidden: false });

    const first = initPomoStore();
    first.setPreset("custom", false);
    first.setCustomDuration("work", 45, false);
    first.startTimer();
    vi.advanceTimersByTime(60_000); // 44m left of 45m
    expect(first.isRunning).toBe(true);
    expect(first.timeLeft).toBe(44 * 60);
    expect(storage.getItem("pomoRunningTimer")).toBeTruthy();

    // Another tab changes custom work duration to 15m in localStorage
    const savedState = JSON.parse(storage.getItem("pomoState")!);
    savedState.custom.work = 15;
    storage.setItem("pomoState", JSON.stringify(savedState));

    first.clearRunTimers();
    const reloaded = initPomoStore();
    reloaded.init();
    expect(reloaded.isRunning).toBe(true);
    expect(reloaded.totalTime).toBe(45 * 60);
    expect(reloaded.timeLeft).toBe(44 * 60);
    reloaded.stopTimer();
  });

  test("extendFocus adds time while running/paused and from the completed banner; finishEarly logs partial time with Undo", () => {
    vi.useFakeTimers();
    const storage = makeStorage();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("sessionStorage", storage);
    const toasts: Array<{ title: string; onAction?: () => void }> = [];
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      dispatchEvent: (ev: { detail?: { title: string; onAction?: () => void } }) => {
        if (ev?.detail) toasts.push(ev.detail);
      },
      Alpine: { store: () => ({}) }
    });
    vi.stubGlobal("CustomEvent", class { detail: unknown; constructor(_t: string, i?: { detail?: unknown }) { this.detail = i?.detail; } });
    vi.stubGlobal("document", { addEventListener: vi.fn(), hidden: false });

    const store = initPomoStore();
    store.startTimer();
    vi.advanceTimersByTime(5 * 60 * 1000); // 5 min elapsed, 20 min left
    store.extendFocus(5);
    expect(store.totalTime).toBe(30 * 60);
    expect(store.timeLeft).toBe(25 * 60);

    // Finish early with logging -> logs 5 min and switches to break
    store.finishEarly(true);
    expect(store.isBreak).toBe(true);
    expect(store.sessions).toHaveLength(1);
    expect(store.sessions[0].minutes).toBe(5);

    // Undo restores the focus timer and removes the partial logged session
    toasts.at(-1)?.onAction?.();
    expect(store.isBreak).toBe(false);
    expect(store.sessions).toHaveLength(0);
    store.stopTimer();

    // Bonus focus from completed banner
    store.isBreak = true;
    store.lastCompleted = { wasBreak: false, minutes: 25 };
    store.extendFocus(5);
    expect(store.isBreak).toBe(false);
    expect(store.isRunning).toBe(true);
    expect(store.totalTime).toBe(5 * 60);
    store.stopTimer();
  });

  test("custom longBreak can be set independently and is kept when short break changes", () => {
    const storage = makeStorage();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("sessionStorage", storage);
    vi.stubGlobal("window", { addEventListener: vi.fn(), dispatchEvent: vi.fn(), Alpine: { store: () => ({}) } });

    const store = initPomoStore();
    store.setPreset("custom", false);
    store.setCustomDuration("longBreak", 20, false);
    expect(store.custom.longBreak).toBe(20);
    store.setCustomDuration("break", 7, false);
    expect(store.custom.break).toBe(7);
    expect(store.custom.longBreak).toBe(20);
  });
});

describe("Wave 2: todoStore edge cases", () => {
  function makeTodos(settings: Record<string, unknown> = {}) {
    const storage = makeStorage();
    const listeners = new Map<string, (e: any) => void>();
    const toasts: Array<{ title: string; onAction?: () => void }> = [];
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("document", { addEventListener: vi.fn(), hidden: false });
    vi.stubGlobal("CustomEvent", class { detail: unknown; constructor(_t: string, i?: { detail?: unknown }) { this.detail = i?.detail; } });
    vi.stubGlobal("window", {
      setTimeout: vi.fn(),
      clearTimeout: vi.fn(),
      addEventListener: (name: string, fn: (e: any) => void) => listeners.set(name, fn),
      dispatchEvent: (ev: { detail?: { title: string; onAction?: () => void } }) => {
        if (ev?.detail) toasts.push(ev.detail);
      },
      Alpine: { store: (name: string) => name === "settings" ? settings : {} }
    });
    const store = initTodoStore();
    store.init();
    return { store, storage, toasts, dispatch: (name: string, event: any) => listeners.get(name)?.(event) };
  }

  test("skipCluster shows unclustered Inbox tasks instead of wrapping prematurely", () => {
    const { store } = makeTodos();
    const c1 = store.createCluster("Work");
    store.addTodo("Cluster task", { parentId: c1 });
    const inboxId = store.addTodo("Inbox task");

    store.skipCluster(c1);
    expect(store.skippedClusters).toEqual([c1]);
    expect(store.nextTask?.id).toBe(inboxId);
  });

  test("toggleTodo and setBlockDone never mark a cluster completed", () => {
    const { store } = makeTodos();
    const c1 = store.createCluster("Biology");
    const block: ScheduledItem = { id: "b1", taskId: c1, date: "2026-04-06", startTimeMinutes: 540, endTimeMinutes: 600 };
    store.toggleTodo(c1);
    store.setBlockDone(block, "2026-04-06", true);
    expect(store.find(c1)?.completed).toBe(false);
    expect(store.history).toHaveLength(0);
  });

  test("addTodo clamps estimateMinutes to cleanMinutes cap (480)", () => {
    const { store } = makeTodos();
    const id = store.addTodo("Huge task", { estimateMinutes: 999 });
    expect(store.find(id)?.estimateMinutes).toBe(480);
  });

  test("corrupt storage event preserves in-memory todos instead of wiping them", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { store, storage, dispatch } = makeTodos();
    store.addTodo("Keep me");
    store.writeTodos();
    storage.setItem("todos", "{not valid json");
    dispatch("storage", { key: "todos", storageArea: storage });
    expect(store.items.map(t => t.todo)).toEqual(["Keep me"]);
    expect(error).toHaveBeenCalled();
  });

  test("restoreRemoval deduplicates entries that reappeared via another tab", () => {
    const { store } = makeTodos();
    const id = store.addTodo("Unique task");
    const snap = store.captureRemoval(new Set([id]));
    // Simulate task already present when Undo fires
    store.restoreRemoval(snap);
    expect(store.items.filter(t => t.id === id)).toHaveLength(1);
  });

  test("undoAutoPlan does not remove a planned block converted to repeating", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 3, 6, 8, 0)); // Mon 2026-04-06 08:00
    const { store } = makeTodos();
    store.updatePlanning({
      availability: [{ id: "w1", weekdays: [1], start: 540, end: 720 }],
      duration: 60,
      gap: 0
    });
    store.addTodo("Study");
    const plan = store.autoPlan("2026-04-06", 1);
    expect(plan.blocks).toHaveLength(1);
    const block = store.scheduledItems[0];
    block.repeat = { weekdays: [1], until: null, doneDates: [] };

    const removed = store.undoAutoPlan(plan);
    expect(removed).toBe(0);
    expect(store.scheduledItems).toHaveLength(1);
  });

  test("siblingsOf treats undefined completed as false", () => {
    const { store } = makeTodos();
    store.items = [
      { id: "a", todo: "A", completed: false, isCluster: false, isPinned: false, parentId: null, createdAt: "2026-01-01" },
      { id: "b", todo: "B", isCluster: false, isPinned: false, parentId: null, createdAt: "2026-01-01" } as Todo
    ];
    expect(store.siblingsOf(store.items[0]).map(t => t.id)).toEqual(["a", "b"]);
  });

  test("autoPlan applies settings.estimateBuffer to estimated tasks and removeScheduledItemWithUndo restores cleanly", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 3, 6, 8, 0));
    const { store, toasts } = makeTodos({ estimateBuffer: 1.5 });
    store.updatePlanning({
      availability: [{ id: "w1", weekdays: [1], start: 540, end: 720 }],
      duration: 45,
      gap: 0
    });
    store.addTodo("Draft spec", { estimateMinutes: 40 }); // 40 * 1.5 = 60m
    const plan = store.autoPlan("2026-04-06", 1);
    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].endTimeMinutes - plan.blocks[0].startTimeMinutes).toBe(60);

    const blockId = plan.blocks[0].id;
    store.removeScheduledItemWithUndo(blockId);
    expect(store.scheduledItems).toHaveLength(0);
    toasts.at(-1)?.onAction?.();
    expect(store.scheduledItems).toHaveLength(1);
    expect(store.scheduledItems[0].id).toBe(blockId);
  });
});

describe("Wave 2: goalsStore, settingsStore, and resolveQuickAddTask", () => {
  test("mindfulPromptForWeek rotates cleanly across DST transitions without skipping or repeating", () => {
    const weeks = ["2026-03-02", "2026-03-09", "2026-03-16", "2026-03-23", "2026-10-26", "2026-11-02", "2026-11-09"];
    for (let i = 1; i < weeks.length; i++) {
      // Consecutive Mondays are always distinct prompts
      if (weeks[i] === "2026-10-26") continue;
      expect(mindfulPromptForWeek(weeks[i])).not.toBe(mindfulPromptForWeek(weeks[i - 1]));
    }
    // 8 consecutive weeks hit all 8 prompts exactly once
    const eightWeeks = ["2026-02-23", "2026-03-02", "2026-03-09", "2026-03-16", "2026-03-23", "2026-03-30", "2026-04-06", "2026-04-13"];
    expect(new Set(eightWeeks.map(mindfulPromptForWeek)).size).toBe(MINDFUL_PROMPTS.length);
  });

  test("removeGoal clears linked weeklyIntentions and removeGoalWithUndo restores both", () => {
    const storage = makeStorage();
    const toasts: Array<{ title: string; onAction?: () => void }> = [];
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("CustomEvent", class { detail: unknown; constructor(_t: string, i?: { detail?: unknown }) { this.detail = i?.detail; } });
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      dispatchEvent: (ev: { detail?: { title: string; onAction?: () => void } }) => {
        if (ev?.detail) toasts.push(ev.detail);
      }
    });
    const store = initGoalsStore();
    store.init();
    const goalId = store.addGoal("Ship v2");
    store.saveCheckIn({
      week: "2026-04-06",
      weeklyIntentions: [{ id: "i1", text: "Write docs", goalId, done: false }]
    });

    store.removeGoalWithUndo(goalId);
    expect(store.goals).toHaveLength(0);
    expect(store.checkInFor("2026-04-06").weeklyIntentions[0].goalId).toBeNull();

    toasts.at(-1)?.onAction?.();
    expect(store.goals.map(g => g.id)).toEqual([goalId]);
    expect(store.checkInFor("2026-04-06").weeklyIntentions[0].goalId).toBe(goalId);
  });

  test("resolveQuickAddTask preserves unresolved #tags as title and resolves first matching cluster", () => {
    const clusters = [{ id: "c-work", todo: "Work" }];
    const onlyUnresolved = resolveQuickAddTask(parseQuickAdd("#PR42", "2026-04-06"), clusters);
    expect(onlyUnresolved.title).toBe("#PR42");
    expect(onlyUnresolved.parentId).toBeNull();

    const mixed = resolveQuickAddTask(parseQuickAdd("Review #Work #PR42 30m", "2026-04-06"), clusters);
    expect(mixed.title).toBe("Review #PR42");
    expect(mixed.parentId).toBe("c-work");
    expect(mixed.estimateMinutes).toBe(30);

    const explicitCluster = resolveQuickAddTask(parseQuickAdd("Review #Work", "2026-04-06"), clusters, {
      parentId: "other",
      clusterPicked: true
    });
    expect(explicitCluster.parentId).toBe("other");
  });

  test("settingsStore validates estimateBuffer and keeps lastBackupAt across reset", () => {
    const storage = makeStorage({ settings: JSON.stringify({ estimateBuffer: 1.25, alarmVolume: Number.NaN }) });
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("document", { documentElement: { dataset: {} }, querySelector: () => null });
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
    vi.stubGlobal("window", { addEventListener: vi.fn(), dispatchEvent: vi.fn() });

    const store = initSettingsStore();
    store.init();
    expect(store.estimateBuffer).toBe(1.25);
    expect(store.alarmVolume).toBe(0.7);
    store.recordBackup();
    const backedUp = store.lastBackupAt;
    expect(backedUp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    store.reset();
    expect(store.estimateBuffer).toBe(1);
    expect(store.lastBackupAt).toBe(backedUp);
  });
});
