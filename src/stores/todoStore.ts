import { toDateKey, fromDateKey, addDays, minutesNow } from "../lib/dates";
import { planTasks, unplannedOpenTasks, type AvailabilityWindow } from "../lib/autoPlan";
import { createId } from "../lib/id";
import { loadJson, saveJson } from "../lib/storage";
import { sanitizeTodoHierarchy } from "../lib/storedData";
import { dispatchToast } from "../lib/notifications";
import type { Milestone } from "../lib/confetti";
import { blockMinutes, cleanMinutes } from "../lib/estimates";
import { mergeLists } from "../lib/mergeLists";

export const DAILY_FOCUS_LIMIT = 3;

export interface Todo {
  id: string;
  todo: string;
  completed: boolean;
  isCluster: boolean;
  isPinned: boolean;
  parentId: string | null;
  dueDate?: string | null; // Local date as YYYY-MM-DD
  focusDate?: string | null; // Daily Big 3: starred for this local date (YYYY-MM-DD)
  color?: string; // Clusters only: a key of CLUSTER_COLORS
  createdAt: string;
  updatedAt?: string;
  startedAt?: string; // Set while the task is in the board's In progress column
  zenDeferredStart?: string; // The start timestamp that Skip Task deferred in Zen mode
  completedAt?: string;
  estimateMinutes?: number | null; // Set by the user, or parsed from quick add
}

// One finished task, kept after the task itself is cleared so Insights can count it
export interface CompletionRecord {
  taskId: string;
  title: string;
  clusterId: string | null;
  clusterName: string; // Kept in case the cluster is deleted later
  dueDate: string | null;
  at: string; // ISO time it was completed
  blockId?: string; // Set when this is one ticked day of a repeating block, not a finished task
}

const HISTORY_LIMIT = 5000;

// Kanban columns. A task's column comes from completed and startedAt.
export type BoardColumn = "todo" | "doing" | "done";

export interface ScheduledItem {
  id: string;
  taskId: string; // A task, or a cluster for a class meeting
  date: string; // Local date as YYYY-MM-DD. A repeating block starts on this day.
  startTimeMinutes: number;
  endTimeMinutes: number;
  repeat?: {
    weekdays: number[]; // 0 = Sunday to 6 = Saturday
    until: string | null; // Last day as YYYY-MM-DD, or null for no end
    doneDates: string[]; // Days the block was checked off. The task stays open for the other days.
  };
}

// Auto-planning preferences: when the user is free to work, and how blocks are sized
export interface Planning {
  availability: AvailabilityWindow[];
  duration: number; // Minutes per planned task
  gap: number; // Free minutes after each planned task
}

const DEFAULT_PLANNING: Planning = { availability: [], duration: 45, gap: 15 };

// What one Auto-plan run changed, so it can be undone
export interface AutoPlanResult {
  blocks: ScheduledItem[]; // The new blocks
  replaced: ScheduledItem[]; // Past one-off blocks of the planned tasks, removed by the plan
  dueDates: { taskId: string; dueDate: string | null }[]; // Due dates before the plan
}

// One entry a destructive action took out of a list, and where it sat, so an
// Undo can put it back at its original position.
export interface RemovedEntry<Entry> {
  entry: Entry;
  index: number;
}

// Everything a destructive action removed from the store's lists: the items
// themselves (with their cluster membership, since parentId travels with them),
// the blocks that pointed at them, and any Zen-mode skip flags.
export interface RemovalSnapshot {
  items: RemovedEntry<Todo>[];
  scheduledItems: RemovedEntry<ScheduledItem>[];
  skippedClusters: RemovedEntry<string>[];
}

const NEW_CLUSTER_NAME = "New cluster";
const PERSISTED_KEYS = ["todos", "skippedClusters", "scheduledItems", "planning", "history"] as const;
type PersistedKey = typeof PERSISTED_KEYS[number];

function persistedIdentity(entry: string | { id: string } | CompletionRecord): string {
  return typeof entry === "string" ? entry
    : "id" in entry ? entry.id : JSON.stringify([entry.taskId, entry.at, entry.blockId]);
}

// Cluster colors, picked in this order for new clusters. Each key is a CSS variable
// (--c-<key>) in Layout.astro with separate light and dark values. The order keeps
// neighbors distinct for color-blind readers; check changes with a palette validator.
// The last four extend the set so up to 12 clusters each get their own color.
const CLUSTER_COLORS = ["teal", "indigo", "amber", "sky", "rose", "violet", "emerald", "orange", "pink", "lime", "cyan", "fuchsia"];

export function initTodoStore() {
  return {
    items: [] as Todo[],
    skippedClusters: [] as string[],
    scheduledItems: [] as ScheduledItem[],
    planning: { ...DEFAULT_PLANNING } as Planning,
    history: [] as CompletionRecord[],
    saveTimer: undefined as ReturnType<typeof window.setTimeout> | undefined,
    writesSuspended: false,
    savedJson: {} as Partial<Record<PersistedKey, string>>,

    get clusters(): Todo[] {
      return this.items.filter(item => item.isCluster);
    },

    // What statistics count: finished tasks, plus one entry for each ticked day of a repeating
    // block. A routine ticked on a day its task was also finished counts once.
    get completions(): CompletionRecord[] {
      if (!this.history.some(record => record.blockId)) return this.history;
      const dayKey = (record: CompletionRecord) => `${record.taskId}|${toDateKey(new Date(record.at))}`;
      const finished = new Set(this.history.filter(record => !record.blockId).map(dayKey));
      return this.history.filter(record => !record.blockId || !finished.has(dayKey(record)));
    },

    get openTasks(): Todo[] {
      return this.items.filter(item => !item.isCluster && !item.completed);
    },

    get zenTaskOrder(): Todo[] {
      const priority = (task: Todo) => Number(Boolean(task.startedAt && task.startedAt !== task.zenDeferredStart));
      return this.openTasks.sort((a, b) => priority(b) - priority(a));
    },

    // The task Zen mode shows, skipping clusters the user skipped when possible.
    get nextTask(): Todo | null {
      const ordered = this.zenTaskOrder;
      return ordered.find(task => !task.parentId || !this.skippedClusters.includes(task.parentId))
        ?? ordered[0]
        ?? null;
    },

    palette: CLUSTER_COLORS,

    // Alpine calls init() when the store is registered
    init(): void {
      for (const key of PERSISTED_KEYS) this.loadList(key);
      window.addEventListener("storage", event => {
        if (event.storageArea !== localStorage) return;
        for (const key of PERSISTED_KEYS) {
          if (event.key === null || event.key === key) this.loadList(key, true);
        }
      });
      this.recordExistingCompletions();
      this.recordExistingTicks();
      // A write that is waiting when the tab is hidden or closed lands before it really goes
      window.addEventListener("pagehide", () => this.writeTodos());
      document.addEventListener("visibilitychange", () => { if (document.hidden) this.writeTodos(); });
      // Last: it may save, so all lists must be loaded first
      this.giveClustersDistinctColors();
    },

    persistedValue(key: PersistedKey): unknown {
      return key === "todos" ? this.items : this[key];
    },

    loadList(key: PersistedKey, merge = false): void {
      const local = this.persistedValue(key);
      const base = this.savedJson[key];
      const dirty = merge && base !== undefined && JSON.stringify(local) !== base;
      const load = <T extends string | { id: string } | CompletionRecord>(remote: T[]): T[] => {
        this.savedJson[key] = JSON.stringify(remote);
        return dirty ? mergeLists<T>(JSON.parse(base!), local as T[], remote, persistedIdentity) : remote;
      };
      switch (key) {
        case "todos":
          this.items = sanitizeTodoHierarchy(load(loadJson<Todo[]>(key, merge ? this.items : [], [])));
          break;
        case "skippedClusters":
          this.skippedClusters = load(loadJson<string[]>(key, merge ? this.skippedClusters : [], []));
          break;
        case "scheduledItems":
          this.scheduledItems = load(loadJson<ScheduledItem[]>(key, merge ? this.scheduledItems : [], []));
          break;
        case "planning": {
          const remote = { ...DEFAULT_PLANNING, ...loadJson<Partial<Planning>>(key, merge ? this.planning : {}, {}) };
          this.savedJson[key] = JSON.stringify(remote);
          if (!dirty) this.planning = remote;
          break;
        }
        case "history":
          this.history = load(loadJson<CompletionRecord[]>(key, merge ? this.history : [], []));
          break;
      }
      if (dirty) this.saveTodos();
    },

    writeList(key: PersistedKey): boolean {
      if (this.writesSuspended) return false;
      const value = this.persistedValue(key);
      const serialized = JSON.stringify(value);
      if (this.savedJson[key] === serialized) return true;
      if (!saveJson(key, value)) return false;
      this.savedJson[key] = serialized;
      return true;
    },

    // Writes happen a beat after the change, out of the completing click's frame, and runs of
    // changes (a drag, a sweep, a plan) share one write. The store stays the source in memory.
    saveTodos(): void {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = window.setTimeout(() => this.writeTodos(), 250);
    },

    writeTodos(): void {
      if (this.writesSuspended) return; // A restore put newer data in storage than we hold
      window.clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
      // Stops at the first failed write, so one full-storage error shows one toast
      for (const key of PERSISTED_KEYS) {
        if (!this.writeList(key)) break;
      }
    },

    // A backup restore wrote storage directly and the page is about to reload: cancel the
    // pending save and hold every later write, or unloading would put our stale lists back.
    suspendWrites(): void {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
      this.writesSuspended = true;
    },

    // Completed tasks from before the history existed, so their stats aren't lost
    recordExistingCompletions(): void {
      const recorded = new Set(this.history.map(record => `${record.taskId}|${record.at}`));
      const missing = this.items.filter(item => !item.isCluster && item.completed && item.completedAt && !recorded.has(`${item.id}|${item.completedAt}`));
      if (!missing.length) return;
      this.history = [...this.history, ...missing.map(task => this.completionRecord(task, task.completedAt!))]
        .sort((a, b) => a.at.localeCompare(b.at));
      this.writeList("history");
    },

    // Days ticked on repeating blocks before ticks were kept in the history
    recordExistingTicks(): void {
      const recorded = new Set(this.history
        .filter(record => record.blockId)
        .map(record => `${record.blockId}|${toDateKey(new Date(record.at))}`));
      const missing: CompletionRecord[] = [];
      for (const item of this.scheduledItems) {
        for (const day of item.repeat?.doneDates ?? []) {
          if (typeof day !== "string" || recorded.has(`${item.id}|${day}`)) continue;
          const record = this.tickRecord(item, day);
          if (record) missing.push(record);
        }
      }
      if (!missing.length) return;
      this.history = [...this.history, ...missing].sort((a, b) => a.at.localeCompare(b.at)).slice(-HISTORY_LIMIT);
      this.writeList("history");
    },

    // One ticked day of a repeating block. Today's tick is timed now; another day's is timed
    // at the block's start, so it counts on the day it was for. A class meeting (a cluster
    // block) is not a to-do, so it has no record.
    tickRecord(item: ScheduledItem, dateKey: string): CompletionRecord | null {
      const task = this.find(item.taskId);
      if (!task || task.isCluster) return null;
      const time = dateKey === toDateKey() ? new Date() : fromDateKey(dateKey);
      if (dateKey !== toDateKey()) time.setMinutes(item.startTimeMinutes);
      return { ...this.completionRecord(task, time.toISOString()), dueDate: null, blockId: item.id };
    },

    completionRecord(task: Todo, at: string): CompletionRecord {
      return {
        taskId: task.id,
        title: task.todo,
        clusterId: task.parentId,
        clusterName: this.clusterName(task.parentId),
        dueDate: task.dueDate ?? null,
        at
      };
    },

    find(id: string): Todo | undefined {
      return this.items.find(item => item.id === id);
    },

    addTodo(todoText: string, fields: Partial<Todo> = {}): string {
      const id = createId();
      const nextFields: Partial<Todo> = { ...fields };
      if (nextFields.estimateMinutes !== undefined) {
        nextFields.estimateMinutes = cleanMinutes(nextFields.estimateMinutes);
      }
      this.items = [...this.items, {
        id,
        todo: todoText,
        completed: false,
        isCluster: false,
        isPinned: false,
        parentId: null,
        dueDate: null,
        createdAt: new Date().toISOString(),
        ...nextFields
      }];
      this.saveTodos();
      return id;
    },

    createCluster(name = NEW_CLUSTER_NAME): string {
      return this.addTodo(name.trim() || NEW_CLUSTER_NAME, { isCluster: true, color: this.nextClusterColor() });
    },

    // The first color no cluster uses yet, or the least used one once all are taken
    nextClusterColor(): string {
      const uses = new Map(CLUSTER_COLORS.map(color => [color, 0]));
      for (const cluster of this.clusters) {
        if (cluster.color && uses.has(cluster.color)) uses.set(cluster.color, uses.get(cluster.color)! + 1);
      }
      return CLUSTER_COLORS.reduce((best, color) => uses.get(color)! < uses.get(best)! ? color : best);
    },

    // Clusters without a color, or sharing one with an earlier cluster, get an unused color.
    // Runs at load, so clusters made before there were enough colors are fixed once.
    giveClustersDistinctColors(): void {
      const taken = new Set<string>();
      const repaint: Todo[] = [];
      for (const cluster of this.clusters) {
        if (cluster.color && CLUSTER_COLORS.includes(cluster.color) && !taken.has(cluster.color)) {
          taken.add(cluster.color);
        } else {
          repaint.push(cluster);
        }
      }
      const free = CLUSTER_COLORS.filter(color => !taken.has(color));
      let changed = false;
      for (const cluster of repaint) {
        const color = free.shift();
        if (!color) break; // More clusters than colors: the rest keep what they have
        cluster.color = color;
        changed = true;
      }
      if (changed) this.saveTodos();
    },

    // Whether another cluster already has this color (the color picker marks these)
    colorTaken(color: string, exceptId: string): boolean {
      return this.clusters.some(cluster => cluster.id !== exceptId && this.clusterColorKey(cluster.id) === color);
    },

    // The cluster of a task, or the cluster itself
    clusterOf(item?: Todo | null): string | null {
      return item?.isCluster ? item.id : item?.parentId ?? null;
    },

    clusterName(clusterId: string | null): string {
      return clusterId ? this.find(clusterId)?.todo ?? "" : "";
    },

    // A cluster's progress. Finished tasks that were cleared from the list still count, from
    // the history, so "Delete completed" never moves a progress bar.
    clusterProgress(clusterId: string): { done: number; total: number } {
      const tasks = this.items.filter(item => !item.isCluster && item.parentId === clusterId);
      const listed = new Set(this.items.map(item => item.id));
      const cleared = new Set(this.history
        .filter(record => !record.blockId && record.clusterId === clusterId && !listed.has(record.taskId))
        .map(record => record.taskId));
      return {
        done: tasks.filter(task => task.completed).length + cleared.size,
        total: tasks.length + cleared.size
      };
    },

    // Clusters made before colors existed get a color from their position
    clusterColorKey(clusterId: string | null): string {
      const cluster = clusterId ? this.find(clusterId) : undefined;
      if (!cluster) return "none";
      if (cluster.color && CLUSTER_COLORS.includes(cluster.color)) return cluster.color;
      const position = Math.max(0, this.clusters.findIndex(item => item.id === clusterId));
      return CLUSTER_COLORS[position % CLUSTER_COLORS.length];
    },

    // A CSS color for inline styles, for example "var(--c-teal)"
    clusterColor(clusterId: string | null): string {
      return `var(--c-${this.clusterColorKey(clusterId)})`;
    },

    setClusterColor(clusterId: string, color: string): void {
      const cluster = this.find(clusterId);
      if (!cluster?.isCluster) return;
      cluster.color = color;
      this.saveTodos();
    },

    setDueDate(taskId: string, dueDate: string | null): void {
      const task = this.find(taskId);
      if (!task) return;
      task.dueDate = dueDate || null;
      task.updatedAt = new Date().toISOString();

      // A new due date moves the task's one-off block to that day, at the same time
      const block = this.scheduledItems.find(item => item.taskId === taskId && !item.repeat);
      if (task.dueDate && block && !task.isCluster && !task.completed) {
        this.saveScheduledItem({ ...block, date: task.dueDate });
        return;
      }
      this.saveTodos();
    },

    // Estimate in minutes, or null to clear it
    setEstimate(taskId: string, minutes: number | null): void {
      const task = this.find(taskId);
      if (!task || task.isCluster) return;
      task.estimateMinutes = cleanMinutes(minutes);
      task.updatedAt = new Date().toISOString();
      this.saveTodos();
    },

    // Daily Big 3: up to 3 starred focus tasks for a given local date
    isFocusFor(task: Todo, dateKey: string = toDateKey()): boolean {
      return !task.isCluster && task.focusDate === dateKey;
    },

    focusTasksFor(dateKey: string = toDateKey()): Todo[] {
      return this.items.filter(item => !item.isCluster && item.focusDate === dateKey);
    },

    openFocusTasksFor(dateKey: string = toDateKey()): Todo[] {
      return this.openTasks.filter(item => item.focusDate === dateKey);
    },

    toggleFocusTask(taskId: string, dateKey: string = toDateKey()): { ok: boolean; starred: boolean; limitReached?: boolean } {
      const task = this.find(taskId);
      if (!task || task.isCluster || task.completed) return { ok: false, starred: false };
      if (task.focusDate === dateKey) {
        task.focusDate = null;
        task.updatedAt = new Date().toISOString();
        this.saveTodos();
        return { ok: true, starred: false };
      }
      if (this.openFocusTasksFor(dateKey).length >= DAILY_FOCUS_LIMIT) {
        dispatchToast({
          title: `${DAILY_FOCUS_LIMIT} focus tasks already starred`,
          body: "Unstar one first to keep the day manageable."
        });
        return { ok: false, starred: false, limitReached: true };
      }
      task.focusDate = dateKey;
      task.updatedAt = new Date().toISOString();
      this.saveTodos();
      return { ok: true, starred: true };
    },

    // Gently move unfinished tasks due today or earlier to tomorrow without
    // silently relocating their scheduled blocks into occupied tomorrow slots
    carryOverToTomorrow(taskIds: string[], tomorrowKey: string = addDays(toDateKey(), 1)): number {
      let moved = 0;
      const now = new Date().toISOString();
      for (const id of taskIds) {
        const task = this.find(id);
        if (!task || task.isCluster || task.completed) continue;
        if (task.dueDate !== tomorrowKey) {
          task.dueDate = tomorrowKey;
          task.updatedAt = now;
          moved++;
        }
      }
      if (moved > 0) this.saveTodos();
      return moved;
    },

    // A repeating block is returned as stored, for each day it repeats on
    scheduledItemsOn(dateKey: string = toDateKey()): ScheduledItem[] {
      const weekday = fromDateKey(dateKey).getDay();
      return this.scheduledItems
        .filter(item => item.repeat
          ? item.repeat.weekdays.includes(weekday) && item.date <= dateKey && (!item.repeat.until || dateKey <= item.repeat.until)
          : item.date === dateKey)
        .sort((a, b) => a.startTimeMinutes - b.startTimeMinutes);
    },

    // A repeating block is checked off one day at a time, so its other days stay open.
    // Its task is never marked completed by a tick.
    isBlockDone(item: ScheduledItem, dateKey: string): boolean {
      return item.repeat ? item.repeat.doneDates.includes(dateKey) : Boolean(this.find(item.taskId)?.completed);
    },

    toggleBlockDone(item: ScheduledItem, dateKey: string): void {
      this.setBlockDone(item, dateKey, !this.isBlockDone(item, dateKey));
    },

    setBlockDone(item: ScheduledItem, dateKey: string, done: boolean): void {
      if (this.isBlockDone(item, dateKey) === done) return;
      if (!item.repeat) {
        const task = this.find(item.taskId);
        if (!task || task.isCluster) return;
        this.toggleTodo(item.taskId);
        return;
      }
      const { doneDates } = item.repeat;
      item.repeat.doneDates = done ? [...doneDates, dateKey] : doneDates.filter(day => day !== dateKey);

      // Each ticked day is one history entry, so routines count in Insights and streaks.
      // Unticking takes that day's entry out again.
      const record = done ? this.tickRecord(item, dateKey) : null;
      this.history = this.history.filter(entry => !(entry.blockId === item.id && toDateKey(new Date(entry.at)) === dateKey));
      if (record) this.history = [...this.history, record].sort((a, b) => a.at.localeCompare(b.at)).slice(-HISTORY_LIMIT);
      this.saveTodos();
    },

    // Captures what removing these ids would take out: the items at their positions,
    // the blocks that point at them, and the Zen skip flags naming them. Pass the
    // snapshot to restoreRemoval to put every entry back exactly where it was.
    captureRemoval(ids: Set<string>): RemovalSnapshot {
      return {
        items: this.items.map((entry, index) => ({ entry, index })).filter(({ entry }) => ids.has(entry.id)),
        scheduledItems: this.scheduledItems.map((entry, index) => ({ entry, index })).filter(({ entry }) => ids.has(entry.taskId)),
        skippedClusters: this.skippedClusters.map((entry, index) => ({ entry, index })).filter(({ entry }) => ids.has(entry))
      };
    },

    // Puts a removal snapshot back the way it was: each entry lands at its original
    // index (or the end of the list if new items have since shortened it), with the
    // entries at lower indexes restored first so every original index still lines up.
    // Persists through the store's usual save path, like every other mutation.
    restoreRemoval(snapshot: RemovalSnapshot): void {
      const putBack = <Entry extends string | { id: string }>(list: Entry[], removed: RemovedEntry<Entry>[]): Entry[] => {
        if (!removed.length) return list;
        const present = new Set(list.map(persistedIdentity));
        const restored = [...list];
        for (const { entry, index } of [...removed].sort((a, b) => a.index - b.index)) {
          const id = persistedIdentity(entry);
          if (present.has(id)) continue;
          present.add(id);
          restored.splice(Math.min(index, restored.length), 0, entry);
        }
        return restored;
      };
      // A restored task whose cluster has since been deleted comes back as a loose task,
      // so it stays visible instead of pointing at a cluster that no longer exists
      const restored = putBack(this.items, snapshot.items);
      const clusterIds = new Set(restored.filter(item => item.isCluster).map(item => item.id));
      this.items = restored.map(item => item.parentId && !clusterIds.has(item.parentId) ? { ...item, parentId: null } : item);
      this.scheduledItems = putBack(this.scheduledItems, snapshot.scheduledItems);
      this.skippedClusters = putBack(this.skippedClusters, snapshot.skippedClusters);
      this.saveTodos();
    },

    // Removes the captured ids and fires the Undo toast that restores them. The
    // snapshot lives in the toast, so the undo expires with it.
    removeWithUndoToast(ids: Set<string>, title: string, body: string): void {
      const snapshot = this.captureRemoval(ids);
      if (!snapshot.items.length) return;
      this.removeItems(ids);
      dispatchToast({
        title,
        body,
        actionLabel: "Undo",
        onAction: () => this.restoreRemoval(snapshot)
      });
    },

    deleteTodo(id: string): void {
      const todo = this.find(id);
      if (!todo) return;

      // A pinned cluster still needs its explicit confirm; undo covers everything else
      if (todo.isCluster && todo.isPinned &&
          !confirm(`"${todo.todo}" is pinned. Delete it and all of its tasks?`)) {
        return;
      }

      const ids = new Set(this.items.filter(item => item.id === id || item.parentId === id).map(item => item.id));
      this.removeWithUndoToast(ids, `${todo.isCluster ? "Cluster" : "Task"} deleted`, todo.todo);
    },

    // Completed items that "Delete completed" clears: finished tasks, plus the
    // unpinned clusters whose tasks are all complete. A cluster with blocks is a
    // class on the timetable, so it stays.
    completedRemovalIds(): string[] {
      const finishedClusterIds = this.clusters
        .filter(cluster => {
          if (cluster.isPinned || this.scheduledItems.some(entry => entry.taskId === cluster.id)) return false;
          const tasks = this.items.filter(item => item.parentId === cluster.id);
          return tasks.length > 0 && tasks.every(task => task.completed);
        })
        .map(cluster => cluster.id);

      return this.items
        .filter(item => item.completed || finishedClusterIds.includes(item.id))
        .map(item => item.id);
    },

    deleteCompleted(): void {
      const ids = new Set(this.completedRemovalIds());
      const snapshot = this.captureRemoval(ids);
      const cleared = snapshot.items.filter(({ entry }) => !entry.isCluster).length;
      if (!cleared) return;
      this.removeItems(ids);
      dispatchToast({
        title: "Cleared completed",
        body: `${cleared === 1 ? "1 task" : `${cleared} tasks`} cleared`,
        actionLabel: "Undo",
        onAction: () => this.restoreRemoval(snapshot)
      });
    },

    // Clears only one list's finished tasks: one cluster's (clusterId), or the loose
    // tasks (clusterId null). The Undo the removeWithUndoToast fires puts them back
    // in their exact positions.
    clearClusterCompleted(clusterId: string | null): void {
      const ids = new Set(this.items
        .filter(item => !item.isCluster && item.completed && (item.parentId ?? null) === clusterId)
        .map(item => item.id));
      const count = ids.size;
      if (!count) return;
      const where = clusterId ? this.clusterName(clusterId) || "its cluster" : "loose tasks";
      this.removeWithUndoToast(ids, `Cleared ${count === 1 ? "1 completed task" : `${count} completed tasks`}`, `From ${where}`);
    },

    // Removes items and everything that points at them. Severed goal links are the
    // one part of a removal that an undo snapshot cannot put back.
    removeItems(ids: Set<string>): void {
      const progress = new Map(this.clusters.filter(cluster => ids.has(cluster.id))
        .map(cluster => [cluster.id, this.clusterProgress(cluster.id)]));
      this.items = this.items.filter(item => !ids.has(item.id));
      this.scheduledItems = this.scheduledItems.filter(entry => !ids.has(entry.taskId));
      this.skippedClusters = this.skippedClusters.filter(clusterId => !ids.has(clusterId));
      this.saveTodos();
      (window.Alpine?.store?.("goals") as { unlinkClusters?: (progress: Map<string, { done: number; total: number }>) => void } | undefined)?.unlinkClusters?.(progress);
    },

    toggleTodo(id: string, completionTime?: string): void {
      const todo = this.find(id);
      if (!todo || todo.isCluster) return;

      const now = new Date().toISOString();
      const completedAt = completionTime ?? now;
      if (todo.completed) {
        this.history = this.history.filter(record => !(!record.blockId && record.taskId === id && record.at === todo.completedAt));
      } else {
        const history = [...this.history, this.completionRecord(todo, completedAt)];
        if (completionTime) history.sort((a, b) => a.at.localeCompare(b.at));
        this.history = history.slice(-HISTORY_LIMIT);
      }
      todo.completed = !todo.completed;
      todo.completedAt = todo.completed ? completedAt : undefined;
      if (todo.completed) todo.startedAt = undefined;
      todo.updatedAt = now;
      this.saveTodos();
    },

    // The biggest thing a just-finished task wraps up: every open task, its cluster, or only itself
    milestoneOf(task: Todo): Milestone {
      if (!this.openTasks.length) return "all";
      return this.siblingsOf(task, false).every(item => item.completed) ? "cluster" : "task";
    },

    // Set completion with toggleTodo, not here, so history stays in step.
    updateTask(id: string, updates: Partial<Omit<Todo, "id" | "completed" | "completedAt" | "isCluster">>): void {
      const task = this.find(id);
      if (!task) return;

      const next = { ...updates };
      if (next.todo !== undefined) {
        // Clusters fall back to a default name; tasks keep their previous title
        const title = next.todo.trim();
        if (title) next.todo = title;
        else if (task.isCluster) next.todo = NEW_CLUSTER_NAME;
        else delete next.todo;
      }
      if (!Object.keys(next).length) return;

      Object.assign(task, next, { updatedAt: new Date().toISOString() });
      this.saveTodos();
    },

    // A plain move into a cluster, keeping the task's place in the list order
    moveTask(taskId: string, clusterId: string): void {
      this.moveTaskTo(taskId, { clusterId });
    },

    // An ordered move: into a cluster, or out to loose tasks (clusterId null). With a
    // target task it lands directly before (or after) that task; without one it only
    // reassigns parentId and keeps its place in the list order, so a drop on a list
    // container never clobbers the exact placement a row's drop in that list just made.
    // Returns whether anything moved: a no-op restores nothing, saves nothing, announces nothing.
    moveTaskTo(taskId: string, target: { clusterId: string | null; beforeId?: string; afterId?: string }): boolean {
      const task = this.find(taskId);
      if (!task || task.isCluster) return false;
      const clusterId = target.clusterId ?? null;
      const sameCluster = (task.parentId ?? null) === clusterId;

      if (target.beforeId || target.afterId) {
        if (target.beforeId === taskId || target.afterId === taskId) return false; // Dropped on itself
        const anchor = this.find(target.beforeId ?? target.afterId!);
        if (!anchor || anchor.isCluster) return false;
        const items = this.items.filter(item => item.id !== taskId);
        const index = items.findIndex(item => item.id === anchor.id);
        if (index === -1) return false;
        items.splice(index + (target.beforeId ? 0 : 1), 0, task);
        const sameOrder = items.every((item, i) => item === this.items[i]);
        // The same place in the same cluster: nothing to save
        if (sameOrder && sameCluster) return false;
        if (!sameOrder) this.items = items;
      } else if (sameCluster) {
        return false;
      }

      task.parentId = clusterId;
      task.updatedAt = new Date().toISOString();
      this.saveTodos();
      return true;
    },

    boardColumn(task: Todo): BoardColumn {
      if (task.completed) return "done";
      return task.startedAt ? "doing" : "todo";
    },

    // Moves a task to a board column. With a target task it lands just before
    // (or after) that card; without one it keeps its place in list order.
    moveToColumn(taskId: string, column: BoardColumn, targetId?: string, after = false): void {
      const task = this.find(taskId);
      if (!task || task.isCluster) return;

      if (this.boardColumn(task) !== column) {
        if (column === "done") {
          this.toggleTodo(taskId);
        } else {
          if (task.completed) this.toggleTodo(taskId);
          task.startedAt = column === "doing" ? task.startedAt ?? new Date().toISOString() : undefined;
          task.updatedAt = new Date().toISOString();
        }
      }

      if (targetId && targetId !== taskId) {
        const items = this.items.filter(item => item.id !== taskId);
        const index = items.findIndex(item => item.id === targetId);
        if (index !== -1) {
          items.splice(index + (after ? 1 : 0), 0, task);
          this.items = items;
        }
      }
      this.saveTodos();
    },

    // Tasks in the same cluster (or all unclustered tasks). By default matches the
    // task's completion state so reordering and position helpers stay within the
    // rendered list (open vs completed) and skip hidden siblings.
    siblingsOf(task: Todo, sameCompletion = true): Todo[] {
      const parentId = task.parentId ?? null;
      return this.items.filter(item =>
        !item.isCluster
        && (item.parentId ?? null) === parentId
        && (!sameCompletion || Boolean(item.completed) === Boolean(task.completed))
      );
    },

    swapItems(firstId: string, secondId: string): void {
      const items = [...this.items];
      const i = items.findIndex(item => item.id === firstId);
      const j = items.findIndex(item => item.id === secondId);
      if (i === -1 || j === -1) return;
      [items[i], items[j]] = [items[j], items[i]];
      this.items = items;
      this.saveTodos();
    },

    shiftTask(taskId: string, direction: -1 | 1): void {
      const task = this.find(taskId);
      if (!task || task.isCluster) return;

      const siblings = this.siblingsOf(task);
      const index = siblings.findIndex(item => item.id === taskId);
      if (index === -1) return;
      const neighbor = siblings[index + direction];
      if (neighbor) this.swapItems(taskId, neighbor.id);
    },

    getTaskPosition(taskId: string): number {
      const task = this.find(taskId);
      if (!task || task.isCluster) return 0;
      return this.siblingsOf(task).findIndex(item => item.id === taskId) + 1;
    },

    isFirstTask(taskId: string): boolean {
      return this.getTaskPosition(taskId) === 1;
    },

    isLastTask(taskId: string): boolean {
      const task = this.find(taskId);
      if (!task || task.isCluster) return false;
      return this.getTaskPosition(taskId) === this.siblingsOf(task).length;
    },

    shiftCluster(clusterId: string, direction: -1 | 1): void {
      const clusters = this.clusters;
      const neighbor = clusters[clusters.findIndex(cluster => cluster.id === clusterId) + direction];
      if (neighbor) this.swapItems(clusterId, neighbor.id);
    },

    isFirstCluster(clusterId: string): boolean {
      return this.clusters[0]?.id === clusterId;
    },

    isLastCluster(clusterId: string): boolean {
      return this.clusters[this.clusters.length - 1]?.id === clusterId;
    },

    togglePinCluster(clusterId: string): void {
      const cluster = this.find(clusterId);
      if (!cluster?.isCluster) return;

      cluster.isPinned = !cluster.isPinned;
      this.saveTodos();
    },

    // Zen mode: move a task behind the other open tasks so "Not now" rotates the
    // whole queue instead of starving tasks outside the current cluster or Inbox.
    // When only skipped clusters remain, those become visible again.
    deferTaskInZen(taskId: string): void {
      const task = this.find(taskId);
      if (!task || task.isCluster || task.completed) return;

      const otherOpen = this.openTasks.filter(item => item.id !== taskId);
      if (otherOpen.length === 0) return;
      const items = this.items.filter(item => item.id !== taskId);
      const lastIndex = items.findIndex(item => item.id === otherOpen[otherOpen.length - 1].id);
      items.splice(lastIndex + 1, 0, task);
      if (task.startedAt) task.zenDeferredStart = task.startedAt;
      this.items = items;

      const hasVisibleOther = otherOpen.some(item => !item.parentId || !this.skippedClusters.includes(item.parentId));
      if (!hasVisibleOther) this.skippedClusters = [];
      this.saveTodos();
    },

    // Zen mode: hide a cluster's tasks until no other visible open tasks remain (including Inbox tasks)
    skipCluster(clusterId: string): void {
      const openTasks = this.openTasks;
      const openClusterIds = new Set<string>(
        openTasks.flatMap(item => item.parentId ? [item.parentId] : [])
      );

      let skipped = this.skippedClusters.filter(id => openClusterIds.has(id) && id !== clusterId);
      skipped.push(clusterId);
      const hasVisibleRemaining = openTasks.some(task => !task.parentId || !skipped.includes(task.parentId));
      if (!hasVisibleRemaining) {
        skipped = [clusterId];
      }

      this.skippedClusters = skipped;
      this.saveTodos();
    },

    // An open task is on one day: a one-off block moves the task there. Its other one-off
    // blocks go, and its due date becomes that day, so the schedule, the list and the board agree.
    // Repeating blocks are routines and class meetings (cluster blocks) are not to-dos, so they stay.
    saveScheduledItem(entry: ScheduledItem): void {
      const task = this.find(entry.taskId);
      const movesTask = !entry.repeat && Boolean(task) && !task!.isCluster && !task!.completed;
      const previous = movesTask ? this.scheduledItems.find(item => item.id === entry.id && item.taskId === entry.taskId) : undefined;
      this.scheduledItems = [
        ...this.scheduledItems.filter(item => item.id !== entry.id
          && !(movesTask && item.taskId === entry.taskId && !item.repeat)),
        entry
      ];
      const dateChanged = !previous || Boolean(previous.repeat) || previous.date !== entry.date;
      if (movesTask && dateChanged && task!.dueDate !== entry.date) {
        task!.dueDate = entry.date;
        task!.updatedAt = new Date().toISOString();
      }
      if (previous?.repeat?.doneDates.includes(entry.date)) {
        const tick = this.history.find(record => record.blockId === previous.id && toDateKey(new Date(record.at)) === entry.date);
        if (tick) this.history = this.history.filter(record => record !== tick);
        this.toggleTodo(entry.taskId, tick?.at ?? this.tickRecord(previous, entry.date)?.at);
        return;
      }
      this.saveTodos();
    },

    updatePlanning(changes: Partial<Planning>): void {
      this.planning = { ...this.planning, ...changes };
      this.saveTodos();
    },

    // Plans open tasks into free availability on `dayCount` days from `fromDate`.
    // Skips tasks with a one-off block today or later, or a routine that hasn't ended.
    // A task carried over past an ended block (due after the block and after today) stays out of
    // today's plan, but a plan from a later day can take it. A block that has not ended yet
    // always keeps its task out, so a plan for a later day never removes it.
    // Like saveScheduledItem, a planned task moves to its new day: its past one-off blocks go
    // and its due date becomes that day. Returns what changed so undoAutoPlan can put it back.
    autoPlan(fromDate: string, dayCount: number): AutoPlanResult {
      const today = toDateKey();
      const start = fromDate < today ? today : fromDate;
      const days = Array.from({ length: dayCount }, (_, i) => addDays(start, i));
      const nowMinutes = minutesNow();
      const tasks = unplannedOpenTasks(this.openTasks, this.scheduledItems, fromDate, today, nowMinutes);
      const settings = window.Alpine?.store?.("settings") as { estimateBuffer?: number } | undefined;
      const buffer = typeof settings?.estimateBuffer === "number" && Number.isFinite(settings.estimateBuffer) && settings.estimateBuffer > 0
        ? settings.estimateBuffer
        : 1;

      const blocks = planTasks({
        tasks,
        days,
        availability: this.planning.availability,
        busyOn: day => this.scheduledItemsOn(day).map(item => ({ start: item.startTimeMinutes, end: item.endTimeMinutes })),
        earliestOn: day => day === today ? nowMinutes : 0,
        duration: this.planning.duration,
        // Estimated tasks get a block that fits estimate × buffer; the rest keep the planning default
        durationOf: task => task.estimateMinutes ? blockMinutes(task.estimateMinutes, buffer) : this.planning.duration,
        gap: this.planning.gap
      });

      const created = blocks.map(block => ({
        id: createId(),
        taskId: block.taskId,
        date: block.date,
        startTimeMinutes: block.start,
        endTimeMinutes: block.end
      }));
      const plannedTasks = new Set(created.map(item => item.taskId));
      const replaced = this.scheduledItems.filter(item => !item.repeat && plannedTasks.has(item.taskId));
      const dueDates = created.map(item => ({ taskId: item.taskId, dueDate: this.find(item.taskId)?.dueDate ?? null }));
      this.scheduledItems = [...this.scheduledItems.filter(item => !replaced.includes(item)), ...created];
      const now = new Date().toISOString();
      for (const item of created) {
        const task = this.find(item.taskId)!;
        if (task.dueDate === item.date) continue;
        task.dueDate = item.date;
        task.updatedAt = now;
      }
      this.saveTodos();
      return { blocks: created, replaced, dueDates };
    },

    // Takes a plan back out: its blocks go, and replaced blocks and old due dates come back.
    // A task whose planned block was moved, resized, converted to repeating, or removed keeps what the user chose.
    // Returns the number of blocks removed.
    undoAutoPlan(plan: AutoPlanResult): number {
      const untouched = new Set(plan.blocks
        .filter(block => this.scheduledItems.some(item => item.id === block.id && !item.repeat && item.date === block.date
          && item.startTimeMinutes === block.startTimeMinutes && item.endTimeMinutes === block.endTimeMinutes))
        .map(block => block.taskId));
      const planIds = new Set(plan.blocks.filter(block => untouched.has(block.taskId)).map(block => block.id));
      this.scheduledItems = [
        ...this.scheduledItems.filter(item => !planIds.has(item.id)),
        ...plan.replaced.filter(item => untouched.has(item.taskId))
      ];
      // A due date changed or cleared after the plan is the user's choice, so it stays
      const plannedDate = new Map(plan.blocks.map(block => [block.taskId, block.date]));
      const now = new Date().toISOString();
      for (const { taskId, dueDate } of plan.dueDates) {
        const task = this.find(taskId);
        if (!task || !untouched.has(taskId) || task.dueDate !== plannedDate.get(taskId)) continue;
        task.dueDate = dueDate;
        task.updatedAt = now;
      }
      this.saveTodos();
      return planIds.size;
    },

    removeScheduledItems(ids: string[]): void {
      const remove = new Set(ids);
      this.scheduledItems = this.scheduledItems.filter(item => !remove.has(item.id));
      this.saveTodos();
    },

    removeScheduledItem(id: string): void {
      this.removeScheduledItems([id]);
    },

    removeScheduledItemWithUndo(id: string): void {
      const index = this.scheduledItems.findIndex(item => item.id === id);
      if (index === -1) return;
      const removed = this.scheduledItems[index];
      const title = this.find(removed.taskId)?.todo ?? "";
      this.removeScheduledItem(id);
      dispatchToast({
        title: "Block removed",
        body: title,
        actionLabel: "Undo",
        onAction: () => {
          if (this.scheduledItems.some(item => item.id === removed.id)) return;
          const next = [...this.scheduledItems];
          next.splice(Math.min(index, next.length), 0, removed);
          this.scheduledItems = next;
          this.saveTodos();
        }
      });
    }
  };
}

export function initStores(): void {
  window.Alpine.store("todos", initTodoStore());
}
