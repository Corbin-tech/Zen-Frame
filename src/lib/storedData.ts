import { cleanMinutes } from "./estimates";
import { isDateKey, isMonthKey, isTimeValue } from "./dates";
import type { ScheduledItem, Todo } from "../stores/todoStore";

const HISTORY_LIMIT = 5000;
const SESSION_TEXT_MAX = 200;

const VALID_ACCENTS = new Set(["teal", "ocean", "lavender", "rose", "sunset", "forest", "midnight", "orchid", "honey"]);
const VALID_FONTS = new Set(["inter", "system", "rounded", "serif", "mono", "outfit", "lexend", "atkinson"]);
const VALID_TEXT_SIZES = new Set(["sm", "md", "lg", "xl"]);
const VALID_NAV_LAYOUTS = new Set(["top", "side"]);
const VALID_TIMER_STYLES = new Set(["classic", "chess", "apple", "cat", "digital", "nixie", "flip", "hourglass", "bloom"]);
const VALID_ZEN_BACKGROUNDS = new Set(["none", "glow", "desk", "koi", "swirly", "birds", "rain", "fireflies", "aurora", "sakura"]);
const VALID_ALARM_SOUNDS = new Set(["classic", "chime", "bowl", "marimba", "digital", "none"]);
const VALID_CONFETTI_TRIGGERS = new Set(["task", "cluster", "all"]);
const VALID_BLOCK_LEADS = new Set([0, 5, 10, 15, 30]);
const VALID_ESTIMATE_BUFFERS = new Set([1, 1.25, 1.5]);

const SETTINGS_BOOLEAN_KEYS = new Set([
  "confetti",
  "sidebarCollapsed",
  "showQuotes",
  "zenShowCluster",
  "zenShowDue",
  "zenShowNext",
  "zenShowProgress",
  "zenAmbient",
  "pomoAutoStartBreak",
  "pomoAutoStartFocus",
  "pomoBreathingStart",
  "notifyEnabled",
  "notifyTimer",
  "notifyBlocks",
  "notifyDue",
  "notifyWeeklyCheckIn",
  "notifyPeopleCheckIn",
  "notifyCloseDay"
]);

const SETTINGS_TIME_KEYS = new Set([
  "notifyDueTime",
  "notifyWeeklyCheckInTime",
  "notifyPeopleCheckInTime",
  "notifyCloseDayTime"
]);

const SETTINGS_WEEKDAY_KEYS = new Set([
  "notifyWeeklyCheckInDay",
  "notifyPeopleCheckInDay"
]);

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && Number.isFinite(Date.parse(value));
}

// Focus sessions can carry the task they were linked to. These fields render with x-text,
// but a hand-edited or imported backup can hold any type, so keep only strings (ids may be null).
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

export function cleanWeeklyIntentions(value: unknown): Array<{ id: string; text: string; goalId: string | null; done: boolean }> {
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

// A restored backup may carry anything, so keep only well-formed allow-listed fields.
function normalizeLoadedTodo(raw: Record<string, unknown>): Todo | null {
  if (typeof raw.id !== "string" || raw.id.trim() === "") return null;
  const cleaned: Todo = {
    id: raw.id,
    // Templates call string methods on the title, so a task without one gets an empty title
    todo: typeof raw.todo === "string" ? raw.todo : "",
    parentId: typeof raw.parentId === "string" && raw.parentId ? raw.parentId : null,
    estimateMinutes: cleanMinutes(raw.estimateMinutes)
  } as Todo;
  if (raw.completed !== undefined) cleaned.completed = raw.completed === true;
  if (raw.isCluster !== undefined) cleaned.isCluster = raw.isCluster === true;
  if (raw.isPinned !== undefined) cleaned.isPinned = raw.isPinned === true;
  if (raw.dueDate !== undefined) {
    cleaned.dueDate = isDateKey(raw.dueDate) ? raw.dueDate : null;
  }
  if (raw.focusDate !== undefined) {
    cleaned.focusDate = isDateKey(raw.focusDate) ? raw.focusDate : null;
  }
  if (typeof raw.color === "string") cleaned.color = raw.color;
  if (raw.createdAt !== undefined) {
    cleaned.createdAt = isTimestamp(raw.createdAt) ? raw.createdAt : new Date().toISOString();
  }
  for (const key of ["updatedAt", "startedAt", "completedAt", "zenDeferredStart"] as const) {
    if (isTimestamp(raw[key])) cleaned[key] = raw[key];
  }
  return cleaned;
}

// Keeps cluster/task references coherent: clusters cannot be completed or nested,
// and tasks pointing at a missing/deleted cluster fall back to Inbox (parentId: null).
export function sanitizeTodoHierarchy(items: Todo[]): Todo[] {
  const clusterIds = new Set(items.filter(item => item.isCluster === true).map(item => item.id));
  return items.map(item => {
    if (item.isCluster === true) {
      if (item.parentId !== null || item.completed === true) {
        return { ...item, parentId: null, completed: false };
      }
      return item;
    }
    if (item.parentId && !clusterIds.has(item.parentId)) {
      return { ...item, parentId: null };
    }
    return item;
  });
}

function cleanAvailabilityWindow(window: Record<string, unknown>): Record<string, unknown> | null {
  if (typeof window.id !== "string" || window.id.trim() === "") return null;
  if (typeof window.start !== "number" || !Number.isFinite(window.start) || window.start < 0 || window.start > 1440) return null;
  if (typeof window.end !== "number" || !Number.isFinite(window.end) || window.end < 0 || window.end > 1440) return null;
  const weekdays = Array.isArray(window.weekdays)
    ? [...new Set(window.weekdays.filter((day): day is number => typeof day === "number" && Number.isInteger(day) && day >= 0 && day <= 6))]
    : [];
  return { id: window.id, weekdays, start: Math.round(window.start), end: Math.round(window.end) };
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

  const cleaned: ScheduledItem = {
    id: item.id,
    taskId: item.taskId,
    date: item.date,
    startTimeMinutes: Math.round(item.startTimeMinutes),
    endTimeMinutes: Math.round(item.endTimeMinutes)
  };
  const repeat = cleanScheduledRepeat(item.repeat);
  if (repeat) cleaned.repeat = repeat;
  return cleaned;
}

function cleanHistoryRecord(item: Record<string, unknown>): Record<string, unknown> | null {
  if (typeof item.taskId !== "string" || item.taskId === "" || !isTimestamp(item.at)) return null;
  const cleaned: Record<string, unknown> = { taskId: item.taskId, at: item.at };
  if (typeof item.title === "string") cleaned.title = item.title;
  if (typeof item.clusterId === "string" || item.clusterId === null) cleaned.clusterId = item.clusterId;
  if (typeof item.clusterName === "string") cleaned.clusterName = item.clusterName;
  if (item.dueDate !== undefined) cleaned.dueDate = isDateKey(item.dueDate) ? item.dueDate : null;
  if (typeof item.blockId === "string" && item.blockId !== "") cleaned.blockId = item.blockId;
  return cleaned;
}

function cleanSettingsObject(raw: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  if (typeof raw.name === "string") cleaned.name = raw.name;
  if (typeof raw.accent === "string" && VALID_ACCENTS.has(raw.accent)) cleaned.accent = raw.accent;
  if (typeof raw.font === "string" && VALID_FONTS.has(raw.font)) cleaned.font = raw.font;
  if (typeof raw.textSize === "string" && VALID_TEXT_SIZES.has(raw.textSize)) cleaned.textSize = raw.textSize;
  if (typeof raw.navLayout === "string" && VALID_NAV_LAYOUTS.has(raw.navLayout)) cleaned.navLayout = raw.navLayout;
  if (typeof raw.timerStyle === "string" && VALID_TIMER_STYLES.has(raw.timerStyle)) cleaned.timerStyle = raw.timerStyle;
  if (typeof raw.zenBackground === "string" && VALID_ZEN_BACKGROUNDS.has(raw.zenBackground)) cleaned.zenBackground = raw.zenBackground;
  if (typeof raw.alarmSound === "string" && VALID_ALARM_SOUNDS.has(raw.alarmSound)) cleaned.alarmSound = raw.alarmSound;
  if (typeof raw.confettiTrigger === "string" && VALID_CONFETTI_TRIGGERS.has(raw.confettiTrigger)) cleaned.confettiTrigger = raw.confettiTrigger;
  if (typeof raw.alarmVolume === "number" && Number.isFinite(raw.alarmVolume)) {
    cleaned.alarmVolume = Math.min(1, Math.max(0, raw.alarmVolume));
  }
  if (typeof raw.notifyBlockLead === "number" && VALID_BLOCK_LEADS.has(raw.notifyBlockLead)) {
    cleaned.notifyBlockLead = raw.notifyBlockLead;
  }
  if (typeof raw.estimateBuffer === "number" && VALID_ESTIMATE_BUFFERS.has(raw.estimateBuffer)) {
    cleaned.estimateBuffer = raw.estimateBuffer;
  }
  if (typeof raw.lastClosedDay === "string" && (raw.lastClosedDay === "" || isDateKey(raw.lastClosedDay))) {
    cleaned.lastClosedDay = raw.lastClosedDay;
  }
  if (typeof raw.lastBackupAt === "string" && (raw.lastBackupAt === "" || isTimestamp(raw.lastBackupAt))) {
    cleaned.lastBackupAt = raw.lastBackupAt;
  }
  if (Array.isArray(raw.recapSeenMonths)) {
    cleaned.recapSeenMonths = [...new Set(raw.recapSeenMonths.filter(isMonthKey))].sort().slice(-24);
  }
  if (isObject(raw.dashboardLayout)) {
    const layout: Record<string, string[]> = {};
    for (const zone of ["top", "main", "side"] as const) {
      if (Array.isArray(raw.dashboardLayout[zone])) {
        layout[zone] = raw.dashboardLayout[zone].filter((id): id is string => typeof id === "string" && id !== "");
      }
    }
    cleaned.dashboardLayout = layout;
  }
  for (const key of SETTINGS_BOOLEAN_KEYS) {
    if (typeof raw[key] === "boolean") cleaned[key] = raw[key];
  }
  for (const key of SETTINGS_TIME_KEYS) {
    if (isTimeValue(raw[key])) cleaned[key] = raw[key];
  }
  for (const key of SETTINGS_WEEKDAY_KEYS) {
    const val = raw[key];
    if (typeof val === "number" && Number.isInteger(val) && val >= 0 && val <= 6) cleaned[key] = val;
  }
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
      return Array.isArray(value)
        ? sanitizeTodoHierarchy(uniqueById(value.filter(isObject).map(normalizeLoadedTodo).filter((todo): todo is Todo => todo !== null)))
        : [];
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
        ? value.filter(isObject).map(cleanHistoryRecord).filter((record): record is Record<string, unknown> => record !== null).slice(-HISTORY_LIMIT)
        : [];
    case "goals":
      return Array.isArray(value) ? uniqueById(value.filter(item => isObject(item) && typeof item.id === "string" && item.id !== "" && typeof item.title === "string").map(goal => ({
        id: goal.id as string,
        title: goal.title as string,
        why: typeof goal.why === "string" ? goal.why : "",
        obstaclePlan: typeof goal.obstaclePlan === "string" ? goal.obstaclePlan : "",
        celebration: typeof goal.celebration === "string" ? goal.celebration : "",
        clusterId: typeof goal.clusterId === "string" && goal.clusterId ? goal.clusterId : null,
        progress: typeof goal.progress === "number" && Number.isFinite(goal.progress) ? Math.min(100, Math.max(0, Math.round(goal.progress))) : 0,
        targetDate: isDateKey(goal.targetDate) ? goal.targetDate : null,
        done: goal.done === true,
        reachedAt: isTimestamp(goal.reachedAt) ? goal.reachedAt : null,
        createdAt: isTimestamp(goal.createdAt) ? goal.createdAt : new Date().toISOString()
      }))) : [];
    case "wins":
      return Array.isArray(value) ? uniqueById(value.filter(win => isObject(win)
        && typeof win.id === "string" && win.id !== "" && isDateKey(win.date)
        && typeof win.text === "string" && win.text.trim() !== "").map(cleanWin) as Array<Record<string, unknown> & { id: string }>) : [];
    case "checkIns": {
      if (!isObject(value)) return {};
      const cleaned: Record<string, Record<string, unknown>> = {};
      for (const [week, entry] of Object.entries(value)) {
        // Require a real YYYY-MM-DD key (also prevents "__proto__" / "constructor" pollution)
        if (!isDateKey(week) || !isObject(entry)) continue;
        cleaned[week] = {
          week: isDateKey(entry.week) ? entry.week : week,
          energy: typeof entry.energy === "number" && Number.isFinite(entry.energy) ? Math.min(5, Math.max(0, Math.round(entry.energy))) : 0,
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
        availability: Array.isArray(planning.availability)
          ? uniqueById(planning.availability.filter(isObject).map(cleanAvailabilityWindow)
            .filter((window): window is Record<string, unknown> & { id: string } => window !== null))
          : [],
        duration: typeof planning.duration === "number" && Number.isFinite(planning.duration) && planning.duration >= 1 && planning.duration <= 1440
          ? Math.round(planning.duration) : 45,
        gap: typeof planning.gap === "number" && Number.isFinite(planning.gap) && planning.gap >= 0 && planning.gap <= 1440
          ? Math.round(planning.gap) : 15
      };
    }
    case "settings":
      return isObject(value) ? cleanSettingsObject(value) : {};
    case "pomoState": {
      if (!isObject(value)) return {};
      const cleaned: Record<string, unknown> = {};
      if (value.preset === "pomodoro" || value.preset === "long" || value.preset === "custom") cleaned.preset = value.preset;
      if (typeof value.isBreak === "boolean") cleaned.isBreak = value.isBreak;
      if (typeof value.cycle === "number" && Number.isInteger(value.cycle) && value.cycle >= 0 && value.cycle <= 3) cleaned.cycle = value.cycle;
      if (typeof value.isLongBreak === "boolean") cleaned.isLongBreak = value.isLongBreak;
      if (typeof value.selectedTaskId === "string" || value.selectedTaskId === null) cleaned.selectedTaskId = value.selectedTaskId;
      if (isObject(value.custom)) {
        const custom: Record<string, number> = {};
        if (typeof value.custom.work === "number" && Number.isFinite(value.custom.work)) {
          custom.work = Math.min(180, Math.max(1, Math.round(value.custom.work)));
        }
        if (typeof value.custom.break === "number" && Number.isFinite(value.custom.break)) {
          custom.break = Math.min(60, Math.max(1, Math.round(value.custom.break)));
        }
        if (typeof value.custom.longBreak === "number" && Number.isFinite(value.custom.longBreak)) {
          custom.longBreak = Math.min(60, Math.max(1, Math.round(value.custom.longBreak)));
        }
        cleaned.custom = custom;
      }
      return cleaned;
    }
    case "pomoSessions":
      return Array.isArray(value) ? value.filter(session => isObject(session)
        && isTimestamp(session.completedAt) && typeof session.minutes === "number"
        && Number.isFinite(session.minutes) && session.minutes > 0).map(cleanSession) : [];
    default:
      return value;
  }
}
