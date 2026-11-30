import { cleanMinutes } from "./estimates";
import type { ScheduledItem, Todo } from "../stores/todoStore";

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && Number.isFinite(Date.parse(value));
}

function isDateKey(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

// Focus sessions can carry the task they were linked to. These fields render with x-text,
// but a hand-edited or imported backup can hold any type, so keep only strings (ids may be null).
const SESSION_TEXT_MAX = 200;

function cleanSession(session: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = { completedAt: session.completedAt, minutes: session.minutes };
  for (const key of ["taskId", "taskTitle", "clusterId", "clusterName"]) {
    const field = session[key];
    if (typeof field === "string") clean[key] = field.slice(0, SESSION_TEXT_MAX);
    else if (field === null && (key === "taskId" || key === "clusterId")) clean[key] = null;
  }
  return clean;
}

function cleanWin(win: Record<string, unknown>): Record<string, unknown> {
  return {
    id: String(win.id),
    date: String(win.date),
    text: String(win.text),
    goalId: typeof win.goalId === "string" ? win.goalId : null,
    goalTitle: typeof win.goalTitle === "string" ? win.goalTitle : null,
    createdAt: isTimestamp(win.createdAt) ? win.createdAt : new Date().toISOString()
  };
}

function cleanWeeklyIntentions(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isObject)
    .slice(0, 3)
    .map((item, index) => ({
      id: typeof item.id === "string" && item.id ? item.id : `intention-${index + 1}`,
      text: typeof item.text === "string" ? item.text : "",
      goalId: typeof item.goalId === "string" && item.goalId ? item.goalId : null,
      done: Boolean(item.done)
    }));
}

// A restored backup may carry anything, so keep only well-formed values. The "steps"
// checklist field from older saves is dropped: nothing reads it any more.
function normalizeLoadedTodo(item: Todo & { steps?: unknown }): Todo | null {
  if (typeof item.id !== "string" || item.id.trim() === "") return null;
  const { steps: _steps, ...todo } = item;
  const cleaned: Todo = {
    ...todo,
    id: item.id,
    // Templates call string methods on the title, so a task without one gets an empty title
    todo: typeof todo.todo === "string" ? todo.todo : "",
    parentId: typeof todo.parentId === "string" && todo.parentId ? todo.parentId : null,
    estimateMinutes: cleanMinutes(todo.estimateMinutes)
  };
  if (todo.completed !== undefined) cleaned.completed = todo.completed === true;
  if (todo.isCluster !== undefined) cleaned.isCluster = todo.isCluster === true;
  if (todo.isPinned !== undefined) cleaned.isPinned = todo.isPinned === true;
  if (todo.dueDate !== undefined) {
    cleaned.dueDate = isDateKey(todo.dueDate) ? todo.dueDate : null;
  }
  if (todo.focusDate !== undefined) {
    cleaned.focusDate = isDateKey(todo.focusDate) ? todo.focusDate : null;
  }
  if (cleaned.color !== undefined && typeof cleaned.color !== "string") delete cleaned.color;
  if (cleaned.createdAt !== undefined && !isTimestamp(cleaned.createdAt)) cleaned.createdAt = new Date().toISOString();
  for (const key of ["updatedAt", "startedAt", "completedAt"] as const) {
    if (cleaned[key] !== undefined && !isTimestamp(cleaned[key])) delete cleaned[key];
  }
  return cleaned;
}

function cleanAvailabilityWindow(window: Record<string, unknown>): Record<string, unknown> | null {
  if (typeof window.id !== "string" || window.id.trim() === "") return null;
  if (typeof window.start !== "number" || !Number.isFinite(window.start)) return null;
  if (typeof window.end !== "number" || !Number.isFinite(window.end)) return null;
  const weekdays = Array.isArray(window.weekdays)
    ? [...new Set(window.weekdays.filter((day): day is number => typeof day === "number" && Number.isInteger(day) && day >= 0 && day <= 6))]
    : [];
  return { id: window.id, weekdays, start: window.start, end: window.end };
}

function cleanNote(note: Record<string, unknown>): Record<string, unknown> | null {
  if (typeof note.id !== "string" || note.id.trim() === "") return null;
  if (typeof note.text !== "string") return null;
  const createdAt = isTimestamp(note.createdAt) ? note.createdAt : new Date().toISOString();
  return {
    id: note.id,
    text: note.text,
    pinned: note.pinned === true,
    createdAt,
    updatedAt: isTimestamp(note.updatedAt) ? note.updatedAt : createdAt
  };
}

function cleanScheduledRepeat(value: unknown): ScheduledItem["repeat"] | undefined {
  if (!isObject(value)) return undefined;
  const weekdays = Array.isArray(value.weekdays)
    ? value.weekdays.filter((day): day is number => typeof day === "number" && Number.isInteger(day) && day >= 0 && day <= 6)
    : [];
  const until = isDateKey(value.until) ? value.until : null;
  const doneDates = Array.isArray(value.doneDates) ? value.doneDates.filter(isDateKey) : [];
  return { weekdays, until, doneDates };
}

function cleanScheduledItem(item: Record<string, unknown>): ScheduledItem | null {
  if (typeof item.id !== "string" || item.id.trim() === "") return null;
  if (typeof item.taskId !== "string" || item.taskId.trim() === "") return null;
  if (!isDateKey(item.date)) return null;
  if (typeof item.startTimeMinutes !== "number" || !Number.isFinite(item.startTimeMinutes)) return null;
  if (typeof item.endTimeMinutes !== "number" || !Number.isFinite(item.endTimeMinutes)) return null;
  if (item.startTimeMinutes < 0 || item.endTimeMinutes <= item.startTimeMinutes || item.endTimeMinutes > 1440) return null;

  const { repeat: rawRepeat, ...rest } = item;
  const cleaned: ScheduledItem = {
    ...rest,
    id: item.id,
    taskId: item.taskId,
    date: item.date,
    startTimeMinutes: item.startTimeMinutes,
    endTimeMinutes: item.endTimeMinutes
  };
  const repeat = cleanScheduledRepeat(rawRepeat);
  if (repeat) cleaned.repeat = repeat;
  return cleaned;
}

function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter(item => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

export function normalizeStoredData(key: string, value: unknown): unknown {
  switch (key) {
    case "todos":
      return Array.isArray(value) ? uniqueById(value.filter(isObject).map(item => {
        const todo = normalizeLoadedTodo(item as unknown as Todo);
        if (todo && !isTimestamp(todo.zenDeferredStart)) delete todo.zenDeferredStart;
        return todo;
      }).filter((todo): todo is Todo => todo !== null)) : [];
    case "notes":
      return Array.isArray(value)
        ? uniqueById(value.filter(isObject).map(cleanNote).filter((note): note is Record<string, unknown> & { id: string } => note !== null))
        : [];
    case "skippedClusters":
      return Array.isArray(value)
        ? [...new Set(value.filter((id): id is string => typeof id === "string" && id !== ""))]
        : [];
    case "scheduledItems":
      return Array.isArray(value)
        ? uniqueById(value.filter(isObject).map(cleanScheduledItem).filter((item): item is ScheduledItem => item !== null))
        : [];
    case "history":
      return Array.isArray(value)
        // Sorting and day grouping read `at`, so a record without a real timestamp is dropped
        ? value.filter(item => isObject(item) && typeof item.taskId === "string" && item.taskId !== "" && isTimestamp(item.at))
        : [];
    case "goals":
      return Array.isArray(value) ? uniqueById(value.filter(item => isObject(item) && typeof item.id === "string" && item.id !== "" && typeof item.title === "string").map(goal => ({
        ...goal,
        id: goal.id as string,
        why: typeof goal.why === "string" ? goal.why : "",
        obstaclePlan: typeof goal.obstaclePlan === "string" ? goal.obstaclePlan : "",
        celebration: typeof goal.celebration === "string" ? goal.celebration : "",
        clusterId: typeof goal.clusterId === "string" && goal.clusterId ? goal.clusterId : null,
        progress: typeof goal.progress === "number" && Number.isFinite(goal.progress) ? Math.min(100, Math.max(0, goal.progress)) : 0,
        targetDate: isDateKey(goal.targetDate) ? goal.targetDate : null,
        done: goal.done === true,
        reachedAt: isTimestamp(goal.reachedAt) ? goal.reachedAt : null,
        createdAt: isTimestamp(goal.createdAt) ? goal.createdAt : new Date().toISOString()
      }))) : [];
    case "wins":
      return Array.isArray(value) ? uniqueById(value.filter(win => isObject(win)
        && typeof win.id === "string" && win.id !== "" && typeof win.date === "string"
        && typeof win.text === "string" && win.text.trim() !== "").map(cleanWin) as Array<Record<string, unknown> & { id: string }>) : [];
    case "checkIns": {
      if (!isObject(value)) return {};
      const cleaned: Record<string, Record<string, unknown>> = {};
      for (const [week, entry] of Object.entries(value)) {
        // Assigning a "__proto__" key would swap the object's prototype instead of adding an entry
        if (week === "__proto__" || !isObject(entry)) continue;
        cleaned[week] = {
          ...entry,
          week: typeof entry.week === "string" && entry.week ? entry.week : week,
          energy: typeof entry.energy === "number" && Number.isFinite(entry.energy) ? entry.energy : 0,
          wins: typeof entry.wins === "string" ? entry.wins : "",
          blockers: typeof entry.blockers === "string" ? entry.blockers : "",
          nextFocus: typeof entry.nextFocus === "string" ? entry.nextFocus : "",
          weeklyIntentions: cleanWeeklyIntentions(entry.weeklyIntentions),
          checkInPerson: typeof entry.checkInPerson === "string" ? entry.checkInPerson : "",
          checkInPersonTaskId: typeof entry.checkInPersonTaskId === "string" ? entry.checkInPersonTaskId : null,
          recharge: typeof entry.recharge === "string" ? entry.recharge : "",
          mindfulPrompt: typeof entry.mindfulPrompt === "string" ? entry.mindfulPrompt : "",
          mindfulAnswer: typeof entry.mindfulAnswer === "string" ? entry.mindfulAnswer : "",
          mindfulDismissed: entry.mindfulDismissed === true,
          savedAt: typeof entry.savedAt === "string" ? entry.savedAt : ""
        };
      }
      return cleaned;
    }
    case "planning": {
      const planning = isObject(value) ? value : {};
      return {
        ...planning,
        availability: Array.isArray(planning.availability)
          ? uniqueById(planning.availability.filter(isObject).map(cleanAvailabilityWindow)
            .filter((window): window is Record<string, unknown> & { id: string } => window !== null))
          : [],
        duration: typeof planning.duration === "number" && Number.isFinite(planning.duration) && planning.duration > 0 && planning.duration <= 1440
          ? planning.duration : 45,
        gap: typeof planning.gap === "number" && Number.isFinite(planning.gap) && planning.gap >= 0 && planning.gap <= 1440
          ? planning.gap : 15
      };
    }
    case "pomoSessions":
      return Array.isArray(value) ? value.filter(session => isObject(session)
        && isTimestamp(session.completedAt) && typeof session.minutes === "number"
        && Number.isFinite(session.minutes) && session.minutes > 0).map(cleanSession) : [];
    default:
      return value;
  }
}
