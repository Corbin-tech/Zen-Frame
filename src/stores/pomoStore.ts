import { formatTime, minutesNow } from "../lib/dates";
import { hasOpenDialog, isElementVisible, isTypingTarget } from "../lib/dom";
import { loadJson, saveJson, loadSessionJson, saveSessionJson, removeSession } from "../lib/storage";
import { dispatchToast, UNDO_TOAST_MS } from "../lib/notifications";

export const CYCLE_LENGTH = 4;
export const BREATH_COUNT = 3;
export const BREATH_PHASE_MS = 4000;
const MIN_MINUTES = 1;
const MAX_WORK_MINUTES = 180;
const MAX_BREAK_MINUTES = 60;

export interface CustomDurations {
  work: number;
  break: number;
  longBreak: number;
}

const DEFAULT_CUSTOM: CustomDurations = { work: 30, break: 5, longBreak: 15 };

// Minutes for each built-in preset
export const POMO_DURATIONS = {
  pomodoro: { work: 25, break: 5, longBreak: 15 },
  long: { work: 50, break: 10, longBreak: 25 }
} as const;

export type PomoPreset = keyof typeof POMO_DURATIONS | "custom";
export type PomoStatus = "idle" | "running" | "paused";
export type BreathPhase = "in" | "out";

export interface FocusSession {
  completedAt: string;
  minutes: number;
  taskId?: string | null;
  taskTitle?: string;
  clusterId?: string | null;
  clusterName?: string;
}

export interface CompletedPhase {
  wasBreak: boolean;
  minutes: number;
}

interface PomoSavedState {
  preset?: string;
  isBreak?: boolean;
  cycle?: number;
  isLongBreak?: boolean;
  custom?: Partial<CustomDurations>;
  selectedTaskId?: string | null;
}

interface RunningTimer {
  preset: PomoPreset;
  isBreak: boolean;
  isLongBreak?: boolean;
  endsAt: number;
  totalTime?: number;
  focusTask?: FocusTask | null;
}

interface FocusTask extends PomoLinkedTask {
  clusterName: string;
}

interface PomoLinkedTask {
  id: string;
  todo: string;
  parentId: string | null;
  completed?: boolean;
  isCluster?: boolean;
}

interface PomoTodosApi {
  nextTask?: PomoLinkedTask | null;
  find?: (id: string) => PomoLinkedTask | undefined;
  clusterName?: (id: string | null) => string;
}

const todosApi = () => window.Alpine?.store("todos") as PomoTodosApi | undefined;

interface PomoSnapshot {
  selectedTaskId: string | null;
  focusTask?: FocusTask | null;
  preset: PomoPreset;
  isBreak: boolean;
  cycle: number;
  isLongBreak: boolean;
  custom: CustomDurations;
  totalTime: number;
  timeLeft: number;
  hasStarted?: boolean;
  wasRunning: boolean;
  lastCompleted?: CompletedPhase | null;
  loggedCompletedAt?: string;
}

function isValidPreset(value: unknown): value is PomoPreset {
  return value === "custom" || (typeof value === "string" && Object.hasOwn(POMO_DURATIONS, value));
}

function clampMinutes(value: unknown, fallback: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(max, Math.max(MIN_MINUTES, Math.round(value)));
}

// Same as the toast's Undo button, so Undo never silently does nothing
const UNDO_WINDOW_MS = UNDO_TOAST_MS;

// A countdown belongs to this tab and isn't part of an exported backup.
const RUNNING_TIMER_KEY = "pomoRunningTimer";

// The linked task rides along in sessionStorage, so it gets the same shape check as any
// other stored value: only a well-formed task (or null/undefined) survives.
function cleanFocusTask(value: unknown): FocusTask | null | undefined {
  if (value === undefined || value === null) return value as null | undefined;
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const task = value as Record<string, unknown>;
  if (typeof task.id !== "string" || typeof task.todo !== "string") return null;
  return {
    id: task.id,
    todo: task.todo,
    parentId: typeof task.parentId === "string" ? task.parentId : null,
    completed: task.completed === true,
    isCluster: task.isCluster === true,
    clusterName: typeof task.clusterName === "string" ? task.clusterName : ""
  };
}

function loadRunningTimer(): RunningTimer | null {
  // sessionStorage through loadSessionJson, never a raw JSON.parse
  const timer = loadSessionJson<RunningTimer | null>(RUNNING_TIMER_KEY, null);
  if (!timer || typeof timer !== "object") return null;
  if (isValidPreset(timer.preset)
    && typeof timer.isBreak === "boolean" && typeof timer.endsAt === "number"
    && Number.isFinite(new Date(timer.endsAt).getTime()) && timer.endsAt > 0) {
    const validTotal = typeof timer.totalTime === "number"
      && Number.isFinite(timer.totalTime)
      && timer.totalTime >= MIN_MINUTES * 60
      && timer.totalTime <= MAX_WORK_MINUTES * 60
      ? Math.round(timer.totalTime)
      : undefined;
    return {
      preset: timer.preset,
      isBreak: timer.isBreak,
      isLongBreak: Boolean(timer.isLongBreak),
      endsAt: timer.endsAt,
      ...(validTotal !== undefined ? { totalTime: validTotal } : {}),
      focusTask: cleanFocusTask(timer.focusTask)
    };
  }
  return null;
}

function saveRunningTimer(timer: RunningTimer | null): void {
  if (timer) saveSessionJson(RUNNING_TIMER_KEY, timer);
  else removeSession(RUNNING_TIMER_KEY);
}

declare global {
  interface Window {
    notify?: (kind: string, title: string, body: string) => void;
  }
}

export function initPomoStore() {
  return {
    preset: "pomodoro" as PomoPreset,
    custom: { ...DEFAULT_CUSTOM } as CustomDurations,
    isBreak: false,
    cycle: 0, // Completed focus blocks in the current cycle (0–3)
    isLongBreak: false,
    totalTime: POMO_DURATIONS.pomodoro.work * 60, // Seconds
    timeLeft: POMO_DURATIONS.pomodoro.work * 60, // Seconds
    hasStarted: false,
    isRunning: false,
    isBreathing: false,
    breathingReducedMotion: false,
    breathIndex: 0,
    breathPhase: "in" as BreathPhase,
    breathTimer: null as ReturnType<typeof setTimeout> | null,
    breathingRestore: null as PomoSnapshot | null,
    breathingUndoTitle: null as string | null,
    endsAt: null as number | null,
    timer: null as ReturnType<typeof setInterval> | null,
    deadlineTimer: null as ReturnType<typeof setTimeout> | null,
    sessions: [] as FocusSession[], // Finished focus sessions: { completedAt, minutes }
    undoSnapshot: null as PomoSnapshot | null,
    undoTimer: null as ReturnType<typeof setTimeout> | null,
    lastCompleted: null as CompletedPhase | null,
    // null follows $store.todos.nextTask; "" means general focus (no task); string pins a task id
    selectedTaskId: null as string | null,
    focusTask: undefined as FocusTask | null | undefined,

    // Alpine calls init() when the store is registered
    init(): void {
      this.loadState();
      window.addEventListener("storage", event => {
        if (event.storageArea !== localStorage) return;
        if (event.key === null || event.key === "pomoSessions") this.loadSessions();
        if ((event.key === null || event.key === "pomoState") && !this.isRunning && !this.started && !this.isBreathing) {
          this.loadState();
          this.totalTime = this.phaseTime(this.isBreak, this.isLongBreak);
          this.timeLeft = this.totalTime;
        }
      });
      const running = loadRunningTimer();
      if (running) {
        this.preset = running.preset;
        this.isBreak = running.isBreak;
        this.isLongBreak = Boolean(running.isBreak && running.isLongBreak);
        this.focusTask = running.focusTask;
      }
      this.totalTime = running?.totalTime ?? this.phaseTime(this.isBreak);
      this.timeLeft = this.totalTime;
      if (running) {
        if (running.endsAt <= Date.now()) this.completeTimer(running.endsAt, false);
        else this.runTimer(running.endsAt);
      }
      document.addEventListener("visibilitychange", () => {
        if (document.hidden || !this.isRunning || this.endsAt === null) return;
        const remaining = Math.ceil((this.endsAt - Date.now()) / 1000);
        this.timeLeft = Math.max(0, Math.min(this.totalTime, remaining));
        if (this.timeLeft === 0) this.completeTimer(this.endsAt);
      });

      // Space starts or pauses the timer only while a timer is on screen (the Timer view, or the
      // ring in Next step, where it starts focus on the shown task), unless the user is typing,
      // on a control, holding a modifier, or a dialog is open
      document.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.code !== "Space" || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (isTypingTarget(e.target, "input, textarea, select, button, [role='button'], [contenteditable], [role='dialog']")) return;
        if (hasOpenDialog()) return;
        const timer = Array.from(document.querySelectorAll<HTMLElement>("[data-pomo-timer]")).find(el => isElementVisible(el));
        if (!timer) return;
        const inNextStep = timer.dataset.pomoTimer === "zenmode";
        const todos = todosApi();
        if (inNextStep && !this.isRunning && !todos?.nextTask) return;
        e.preventDefault();
        if (this.isRunning) {
          this.pauseTimer();
        } else if (inNextStep) {
          this.startFocus(todos?.nextTask?.id);
        } else {
          this.startTimer();
        }
      });
    },

    get started(): boolean {
      return this.hasStarted || this.timeLeft < this.totalTime;
    },

    get elapsedSeconds(): number {
      return Math.max(0, this.totalTime - this.timeLeft);
    },

    get elapsedMinutes(): number {
      return Math.round(this.elapsedSeconds / 60);
    },

    get status(): PomoStatus {
      if (this.isRunning) return "running";
      return this.started ? "paused" : "idle";
    },

    get percentComplete(): number {
      return 100 - (this.timeLeft / this.totalTime * 100);
    },

    get minutesText(): string {
      return Math.floor(this.timeLeft / 60).toString().padStart(2, "0");
    },

    get secondsText(): string {
      return (this.timeLeft % 60).toString().padStart(2, "0");
    },

    get formattedTime(): string {
      return `${this.minutesText}:${this.secondsText}`;
    },

    // "MMSS" (or "MMMSS" at 100+ minutes), for the faces that draw each digit
    get digits(): string {
      return this.minutesText + this.secondsText;
    },

    get completedInCycle(): number {
      return this.isLongBreak ? CYCLE_LENGTH : this.cycle;
    },

    get activeTask(): PomoLinkedTask | null {
      if (!this.isBreak && this.focusTask !== undefined) return this.focusTask;
      if (this.selectedTaskId === "") return null;
      const todos = todosApi();
      if (this.selectedTaskId) {
        const chosen = todos?.find?.(this.selectedTaskId);
        if (chosen && !chosen.completed && !chosen.isCluster) return chosen;
      }
      return todos?.nextTask ?? null;
    },

    get activeTaskId(): string {
      return this.activeTask?.id ?? "";
    },

    setTask(taskId: string | null): void {
      this.selectedTaskId = taskId;
      this.saveState();
    },

    // Full length in seconds of the focus, short-break, or long-break phase for the current preset
    phaseTime(isBreak: boolean, isLongBreak?: boolean): number {
      const durations = this.preset === "custom" ? this.custom : POMO_DURATIONS[this.preset];
      if (!isBreak) return durations.work * 60;
      return ((isLongBreak ?? this.isLongBreak) ? durations.longBreak : durations.break) * 60;
    },

    get phaseLabel(): string {
      return this.isBreak ? "Break" : "Focus";
    },

    get statusLabel(): string {
      if (this.isRunning && this.endsAt !== null) {
        return `Ends at ${formatTime(minutesNow(new Date(this.endsAt)))}`;
      }
      if (this.isBreak) {
        const nextMinutes = Math.round(this.phaseTime(false, false) / 60);
        return `Next: ${nextMinutes} min focus`;
      }
      const nextIsLong = this.cycle >= CYCLE_LENGTH - 1;
      const nextMinutes = Math.round(this.phaseTime(true, nextIsLong) / 60);
      return `Next: ${nextMinutes} min ${nextIsLong ? "long break" : "break"}`;
    },

    get completedHeadline(): string {
      if (!this.lastCompleted) return "";
      return this.lastCompleted.wasBreak
        ? "Break done"
        : `Focus done · ${this.lastCompleted.minutes} min logged`;
    },

    get breathCount(): number {
      return BREATH_COUNT;
    },

    get breathNumber(): number {
      return this.breathIndex + 1;
    },

    get breathPrompt(): string {
      if (this.breathingReducedMotion) return "Take three slow breaths.";
      return this.breathPhase === "in" ? "Breathe in" : "Breathe out";
    },

    clearBreathingTimer(): void {
      if (this.breathTimer !== null) {
        clearTimeout(this.breathTimer);
        this.breathTimer = null;
      }
    },

    startBreathing(): void {
      this.clearBreathingTimer();
      const reduced = typeof window !== "undefined"
        && typeof window.matchMedia === "function"
        && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      this.isBreathing = true;
      this.breathingReducedMotion = reduced;
      this.breathIndex = 0;
      this.breathPhase = "in";
      if (!reduced) this.scheduleBreathStep();
    },

    scheduleBreathStep(): void {
      this.clearBreathingTimer();
      this.breathTimer = setTimeout(() => {
        if (!this.isBreathing) return;
        if (this.breathPhase === "in") {
          this.breathPhase = "out";
          this.scheduleBreathStep();
        } else if (this.breathIndex + 1 < BREATH_COUNT) {
          this.breathIndex += 1;
          this.breathPhase = "in";
          this.scheduleBreathStep();
        } else {
          this.finishBreathing();
        }
      }, BREATH_PHASE_MS);
    },

    finishBreathing(): void {
      this.clearBreathingTimer();
      this.isBreathing = false;
      this.breathingReducedMotion = false;
      const restore = this.breathingRestore;
      const undoTitle = this.breathingUndoTitle;
      this.breathingRestore = null;
      this.breathingUndoTitle = null;
      if (restore && undoTitle) this.offerUndo(undoTitle, restore);
      this.startTimer({ skipBreathing: true });
    },

    skipBreathing(): void {
      if (!this.isBreathing) return;
      this.finishBreathing();
    },

    clearRunTimers(): void {
      if (this.timer !== null) {
        clearInterval(this.timer);
        this.timer = null;
      }
      if (this.deadlineTimer !== null) {
        clearTimeout(this.deadlineTimer);
        this.deadlineTimer = null;
      }
    },

    captureSnapshot(extra?: Partial<PomoSnapshot>): PomoSnapshot {
      return {
        selectedTaskId: this.selectedTaskId,
        focusTask: this.focusTask,
        preset: this.preset,
        isBreak: this.isBreak,
        cycle: this.cycle,
        isLongBreak: this.isLongBreak,
        custom: { ...this.custom },
        totalTime: this.totalTime,
        timeLeft: this.timeLeft,
        hasStarted: this.hasStarted,
        wasRunning: this.isRunning,
        lastCompleted: this.lastCompleted,
        ...extra
      };
    },

    applySnapshot(snapshot: PomoSnapshot, keepLastCompleted = false): void {
      this.preset = snapshot.preset;
      this.isBreak = snapshot.isBreak;
      this.cycle = snapshot.cycle;
      this.isLongBreak = snapshot.isLongBreak;
      this.custom = { ...snapshot.custom };
      this.totalTime = snapshot.totalTime;
      this.timeLeft = snapshot.timeLeft;
      this.hasStarted = Boolean(snapshot.hasStarted);
      this.selectedTaskId = snapshot.selectedTaskId;
      this.focusTask = snapshot.focusTask;
      this.lastCompleted = keepLastCompleted ? (snapshot.lastCompleted ?? null) : null;
      if (snapshot.loggedCompletedAt) {
        this.loadSessions();
        const next = this.sessions.filter(session => session?.completedAt !== snapshot.loggedCompletedAt);
        if (next.length !== this.sessions.length) {
          this.sessions = next;
          saveJson("pomoSessions", this.sessions);
        }
      }
      this.saveState();
    },

    recordFocusSession(completedAt: string, minutes: number): void {
      this.loadSessions();
      if (this.sessions.some(session => session?.completedAt === completedAt)) return;
      const task = this.focusTask === undefined ? this.activeTask : this.focusTask;
      const todos = todosApi();
      const session: FocusSession = {
        completedAt,
        minutes,
        ...(task ? {
          taskId: task.id,
          taskTitle: task.todo,
          clusterId: task.parentId ?? null,
          clusterName: this.focusTask?.clusterName ?? todos?.clusterName?.(task.parentId ?? null) ?? ""
        } : {})
      };
      this.sessions = [...this.sessions, session].slice(-500);
      saveJson("pomoSessions", this.sessions);
    },

    cancelBreathing(): void {
      if (!this.isBreathing) return;
      this.clearBreathingTimer();
      this.isBreathing = false;
      this.breathingReducedMotion = false;
      const restore = this.breathingRestore;
      this.breathingRestore = null;
      this.breathingUndoTitle = null;
      if (restore) {
        // startFocus cleared the completion banner; a cancelled breathing start must not lose it
        this.applySnapshot(restore, true);
        if (restore.wasRunning) this.startTimer({ skipBreathing: true });
      } else if (!this.started) {
        this.focusTask = undefined;
      }
    },

    startTimer(options?: { skipBreathing?: boolean }): void {
      if (this.isRunning || this.isBreathing) return;
      this.lastCompleted = null;
      if (this.timeLeft <= 0) this.resetTimer();
      if (!this.isBreak && this.focusTask === undefined) {
        const task = this.activeTask;
        const todos = todosApi();
        this.focusTask = task ? { ...task, clusterName: todos?.clusterName?.(task.parentId) ?? "" } : null;
      }

      const settings = window.Alpine?.store("settings") as { pomoBreathingStart?: boolean } | undefined;
      if (!options?.skipBreathing && !this.isBreak && !this.started && Boolean(settings?.pomoBreathingStart)) {
        this.startBreathing();
        return;
      }

      const endsAt = Date.now() + this.timeLeft * 1000;
      saveRunningTimer({
        endsAt,
        totalTime: this.totalTime,
        preset: this.preset,
        isBreak: this.isBreak,
        isLongBreak: this.isLongBreak,
        focusTask: this.focusTask
      });
      this.runTimer(endsAt);
    },

    runTimer(endsAt: number): void {
      // Keep the same deadline across reloads and throttled background ticks.
      this.clearRunTimers();
      const tick = () => {
        const remaining = Math.ceil((endsAt - Date.now()) / 1000);
        this.timeLeft = Math.max(0, Math.min(this.totalTime, remaining));
        if (this.timeLeft === 0) this.completeTimer(endsAt);
      };
      this.hasStarted = true;
      this.isRunning = true;
      this.endsAt = endsAt;
      this.timer = setInterval(tick, 1000);
      this.deadlineTimer = setTimeout(tick, Math.max(0, endsAt - Date.now()));
      tick();
    },

    stopTimer(): void {
      this.clearBreathingTimer();
      this.isBreathing = false;
      this.breathingReducedMotion = false;
      this.breathingRestore = null;
      this.breathingUndoTitle = null;
      this.isRunning = false;
      this.endsAt = null;
      this.clearRunTimers();
      saveRunningTimer(null);
    },

    pauseTimer(): void {
      this.stopTimer();
    },

    clearUndo(): void {
      if (this.undoTimer !== null) {
        clearTimeout(this.undoTimer);
        this.undoTimer = null;
      }
      this.undoSnapshot = null;
    },

    offerUndo(title: string, saved?: PomoSnapshot): void {
      const snapshot: PomoSnapshot = saved ?? this.captureSnapshot();
      this.clearUndo();
      this.undoSnapshot = snapshot;
      // Read it back: in an Alpine store this is a reactive proxy, which never equals the raw object.
      const stored = this.undoSnapshot;
      const scheduleExpiry = () => {
        if (this.undoTimer) clearTimeout(this.undoTimer);
        this.undoTimer = setTimeout(() => {
          if (this.undoSnapshot === stored) this.clearUndo();
        }, UNDO_WINDOW_MS);
      };
      scheduleExpiry();
      dispatchToast({
        title,
        body: "",
        actionLabel: "Undo",
        onAction: () => this.restoreSnapshot(stored),
        onPause: () => {
          if (this.undoSnapshot === stored && this.undoTimer) {
            clearTimeout(this.undoTimer);
            this.undoTimer = null;
          }
        },
        onResume: () => {
          if (this.undoSnapshot === stored) scheduleExpiry();
        }
      });
    },

    restoreSnapshot(snapshot?: PomoSnapshot): void {
      const target = snapshot ?? this.undoSnapshot;
      if (!target || this.undoSnapshot !== target) return;
      this.clearUndo();
      this.stopTimer();
      this.applySnapshot(target, false);
      if (target.wasRunning) this.startTimer({ skipBreathing: true });
    },

    resetTimer(announceUndo = false): void {
      if (announceUndo) this.lastCompleted = null;
      if (announceUndo && this.started) this.offerUndo("Timer reset");
      this.stopTimer();
      this.hasStarted = false;
      this.focusTask = undefined;
      this.totalTime = this.phaseTime(this.isBreak, this.isLongBreak);
      this.timeLeft = this.totalTime;
      this.saveState();
    },

    // Start or resume a focus session, leaving a break if one is set
    startFocus(taskId?: string): void {
      if (this.isBreathing) {
        const currentId = this.focusTask?.id ?? this.selectedTaskId ?? "";
        if (taskId === undefined || taskId === currentId) return;
        const originalRestore = this.breathingRestore;
        const originalUndoTitle = this.breathingUndoTitle;
        this.stopTimer();
        this.focusTask = undefined;
        this.selectedTaskId = taskId;
        this.saveState();
        this.startTimer();
        if (this.isBreathing) {
          this.breathingRestore = originalRestore;
          this.breathingUndoTitle = originalUndoTitle;
        } else if (originalRestore && originalUndoTitle) {
          this.offerUndo(originalUndoTitle, originalRestore);
        }
        return;
      }
      const before = this.captureSnapshot();
      const switchingTask = !this.isBreak && taskId !== undefined && this.focusTask !== undefined
        && taskId !== (this.focusTask?.id ?? "");
      const hadProgress = this.started;
      const settings = window.Alpine?.store("settings") as { pomoBreathingStart?: boolean } | undefined;
      const deferUndo = Boolean(settings?.pomoBreathingStart) && switchingTask && hadProgress;

      this.lastCompleted = null;
      if (switchingTask) {
        this.resetTimer(!deferUndo);
      }
      if (taskId !== undefined) this.selectedTaskId = taskId;
      if (this.isBreak) {
        this.isBreak = false;
        this.isLongBreak = false;
        this.resetTimer();
      } else if (taskId !== undefined) {
        this.saveState();
      }
      this.startTimer();
      if (this.isBreathing) {
        this.breathingRestore = before;
        this.breathingUndoTitle = deferUndo ? "Timer reset" : null;
      } else if (deferUndo) {
        this.offerUndo("Timer reset", before);
      }
    },

    completeTimer(endsAt: number = Date.now(), alert = true): void {
      this.clearUndo();
      const finishedWasBreak = this.isBreak;
      const finishedMinutes = Math.round(this.totalTime / 60);
      if (!finishedWasBreak) {
        const completedAt = new Date(endsAt).toISOString();
        this.recordFocusSession(completedAt, this.totalTime / 60);
        const nextCycle = this.cycle + 1;
        if (nextCycle >= CYCLE_LENGTH) {
          this.cycle = 0;
          this.isLongBreak = true;
        } else {
          this.cycle = nextCycle;
          this.isLongBreak = false;
        }
      } else {
        this.isLongBreak = false;
      }
      // Advance phase and reset BEFORE playing audio/notifications so any alarm error
      // cannot leave a running timer stuck at 00:00 or prevent logging the session.
      this.isBreak = !this.isBreak;
      this.resetTimer();

      if (alert) this.playAlarm(finishedWasBreak);

      const settings = window.Alpine?.store?.("settings") as {
        pomoAutoStartBreak?: boolean;
        pomoAutoStartFocus?: boolean;
      } | undefined;
      const autoStart = alert && (this.isBreak
        ? Boolean(settings?.pomoAutoStartBreak)
        : Boolean(settings?.pomoAutoStartFocus));
      if (autoStart) {
        this.lastCompleted = null;
        this.startTimer({ skipBreathing: true });
      } else if (alert) {
        this.lastCompleted = { wasBreak: finishedWasBreak, minutes: finishedMinutes };
      }
    },

    // Add more time to the current focus session, or keep focusing for a quick bonus block
    // right after a focus session finishes.
    extendFocus(minutes = 5): void {
      const requested = Math.max(MIN_MINUTES, Math.round(minutes)) * 60;
      if (!this.isBreak && (this.isRunning || this.started)) {
        const add = Math.min(requested, Math.max(0, MAX_WORK_MINUTES * 60 - this.totalTime));
        if (add <= 0) return;
        this.totalTime += add;
        if (this.isRunning && this.endsAt !== null) {
          const nextEndsAt = this.endsAt + add * 1000;
          saveRunningTimer({
            endsAt: nextEndsAt,
            totalTime: this.totalTime,
            preset: this.preset,
            isBreak: this.isBreak,
            isLongBreak: this.isLongBreak,
            focusTask: this.focusTask
          });
          this.runTimer(nextEndsAt);
        } else {
          this.timeLeft += add;
        }
        return;
      }
      if (this.lastCompleted && !this.lastCompleted.wasBreak && this.isBreak && !this.isRunning) {
        const bonus = Math.min(requested, MAX_WORK_MINUTES * 60);
        this.lastCompleted = null;
        this.isBreak = false;
        this.isLongBreak = false;
        this.hasStarted = false;
        this.focusTask = undefined;
        this.totalTime = bonus;
        this.timeLeft = bonus;
        this.saveState();
        this.startTimer({ skipBreathing: true });
      }
    },

    // End a focus block early, optionally logging the elapsed minutes (when >= 1 min) before switching to break.
    finishEarly(logElapsed = false): void {
      if (this.isBreak || !this.started) {
        this.skipPhase();
        return;
      }
      this.lastCompleted = null;
      const elapsed = this.elapsedSeconds;
      const shouldLog = logElapsed && elapsed >= 60;
      const loggedMinutes = shouldLog ? Math.max(1, Math.round(elapsed / 60)) : 0;
      const completedAt = shouldLog ? new Date().toISOString() : undefined;
      const snapshot = this.captureSnapshot(completedAt ? { loggedCompletedAt: completedAt } : undefined);
      if (completedAt) {
        this.recordFocusSession(completedAt, loggedMinutes);
      }
      this.offerUndo(shouldLog ? `Logged ${loggedMinutes} min` : "Focus ended early", snapshot);
      this.isBreak = true;
      this.isLongBreak = false;
      this.resetTimer();
    },

    toggleBreak(announceUndo = true): void {
      this.lastCompleted = null;
      if (announceUndo && this.started) {
        this.offerUndo(this.isBreak ? "Switched to focus" : "Switched to break");
      }
      this.isBreak = !this.isBreak;
      this.isLongBreak = false;
      this.resetTimer();
    },

    skipPhase(): void {
      this.lastCompleted = null;
      this.offerUndo(this.isBreak ? "Break skipped" : "Focus ended early");
      this.isBreak = !this.isBreak;
      this.isLongBreak = false;
      this.resetTimer();
    },

    setPreset(newPreset: PomoPreset, announceUndo = true): void {
      if (newPreset === this.preset) return;
      this.lastCompleted = null;
      if (announceUndo && this.started) this.offerUndo("Timer length changed");
      this.preset = newPreset;
      this.resetTimer();
    },

    setCustomDuration(field: "work" | "break" | "longBreak", minutes: number, announceUndo = true): void {
      const max = field === "work" ? MAX_WORK_MINUTES : MAX_BREAK_MINUTES;
      const next = clampMinutes(minutes, this.custom[field], max);
      if (next === this.custom[field]) return;
      const affectsActive = this.preset === "custom" && (
        (field === "work" && !this.isBreak)
        || (field === "break" && this.isBreak && !this.isLongBreak)
        || (field === "longBreak" && this.isBreak && this.isLongBreak)
      );
      if (affectsActive && announceUndo && this.started) this.offerUndo("Custom length changed");
      const updated: CustomDurations = { ...this.custom, [field]: next };
      if (field === "break") {
        const previousAutoLong = Math.min(MAX_BREAK_MINUTES, Math.max(this.custom.break, this.custom.break * 3));
        if (this.custom.longBreak === previousAutoLong || this.custom.longBreak < next) {
          updated.longBreak = Math.min(MAX_BREAK_MINUTES, Math.max(next, next * 3));
        }
      }
      this.custom = updated;
      if (affectsActive) {
        this.lastCompleted = null;
        this.resetTimer();
      } else {
        this.saveState();
      }
    },

    stepCustom(field: "work" | "break" | "longBreak", delta: number): void {
      this.setCustomDuration(field, this.custom[field] + delta);
    },

    playAlarm(wasBreak?: boolean): void {
      const finishedBreak = wasBreak ?? this.isBreak;
      try {
        // The sound and volume chosen in Settings
        const settings = window.Alpine?.store?.("settings") as { playAlarm?: () => void } | undefined;
        settings?.playAlarm?.();

        // Shown only if timer alerts are on in Settings
        window.notify?.("timer", "Timer complete", `Your ${finishedBreak ? "break" : "focus"} session is complete.`);
      } catch (error) {
        console.error("Could not play timer alarm:", error);
      }
    },

    saveState(): void {
      saveJson("pomoState", {
        preset: this.preset,
        isBreak: this.isBreak,
        cycle: this.cycle,
        isLongBreak: this.isLongBreak,
        custom: this.custom,
        selectedTaskId: this.selectedTaskId
      });
    },

    loadState(): void {
      const state = loadJson<PomoSavedState>("pomoState", {}) ?? {};
      this.preset = isValidPreset(state.preset) ? state.preset : "pomodoro";
      const savedCustom = state.custom && typeof state.custom === "object" ? state.custom : {};
      const work = clampMinutes(savedCustom.work, DEFAULT_CUSTOM.work, MAX_WORK_MINUTES);
      const breakMin = clampMinutes(savedCustom.break, DEFAULT_CUSTOM.break, MAX_BREAK_MINUTES);
      const defaultLong = Math.min(MAX_BREAK_MINUTES, Math.max(breakMin, breakMin * 3));
      const longBreak = clampMinutes(savedCustom.longBreak, defaultLong, MAX_BREAK_MINUTES);
      this.custom = { work, break: breakMin, longBreak };
      this.isBreak = Boolean(state.isBreak);
      this.cycle = typeof state.cycle === "number" && Number.isInteger(state.cycle) && state.cycle >= 0 && state.cycle < CYCLE_LENGTH
        ? state.cycle
        : 0;
      this.isLongBreak = Boolean(state.isLongBreak && this.isBreak);
      this.selectedTaskId = typeof state.selectedTaskId === "string" ? state.selectedTaskId : null;
      this.loadSessions([]);
    },

    // A missing key means the history was cleared (here or in another tab), so it is empty.
    // A failed read keeps `fallback`, which is the in-memory history unless the caller passes one.
    loadSessions(fallback?: FocusSession[]): void {
      this.sessions = loadJson<FocusSession[]>("pomoSessions", fallback ?? this.sessions, []);
    }
  };
}
