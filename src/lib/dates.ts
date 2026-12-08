// Dates are stored as local calendar days ("YYYY-MM-DD") and times as minutes after midnight.
// Do not use toISOString() for a day: it uses UTC and can shift the date.

export type DueTone = "overdue" | "today" | "soon" | "later";

const DAY_MS = 24 * 60 * 60 * 1000;

export function toDateKey(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

// Local midnight of a date key
export function fromDateKey(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

// Strict calendar date key validation: rejects malformed syntax AND impossible dates like "2026-02-31"
export function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = fromDateKey(value);
  return Number.isFinite(date.getTime()) && toDateKey(date) === value;
}

export function isMonthKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}$/.test(value)) return false;
  const month = Number(value.slice(5, 7));
  return month >= 1 && month <= 12;
}

export function isTimeValue(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{2}:\d{2}$/.test(value)) return false;
  const hours = Number(value.slice(0, 2));
  const minutes = Number(value.slice(3, 5));
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
}

export function dayOf(iso: string): string {
  return toDateKey(new Date(iso));
}

// The Monday of the week containing dateKey ("YYYY-MM-DD")
export function weekOf(dateKey: string = toDateKey()): string {
  const day = fromDateKey(dateKey).getDay();
  return addDays(dateKey, day === 0 ? -6 : 1 - day);
}

export function weekdayName(day: number, weekday: "short" | "long" | "narrow" = "short"): string {
  // January 4, 2026 is a Sunday
  return new Date(2026, 0, 4 + day).toLocaleDateString(undefined, { weekday });
}

export function addDays(key: string, days: number): string {
  const date = fromDateKey(key);
  date.setDate(date.getDate() + days);
  return toDateKey(date);
}

// Whole calendar days from one key to another (negative when "to" is earlier)
export function daysBetween(from: string, to: string): number {
  return Math.round((fromDateKey(to).getTime() - fromDateKey(from).getTime()) / DAY_MS);
}

export function formatDate(key: string, options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }): string {
  return fromDateKey(key).toLocaleDateString(undefined, options);
}

// 570 -> "9:30 AM"
export function formatTime(totalMinutes: number): string {
  const hour = Math.floor(totalMinutes / 60) % 24;
  const minute = String(totalMinutes % 60).padStart(2, "0");
  return `${hour % 12 || 12}:${minute} ${hour < 12 ? "AM" : "PM"}`;
}

// 570 <-> "09:30", the value format of time inputs and selects
export function toTimeValue(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(Number.isFinite(totalMinutes) ? totalMinutes : 0)));
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

export function fromTimeValue(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

// 90 -> "1h 30m"
function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}m`;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

// [1, 3, 5] -> "Mon, Wed, Fri" (0 = Sunday)
export function formatWeekdays(weekdays: number[]): string {
  return [...weekdays]
    .sort((a, b) => a - b)
    .map(day => weekdayName(day, "short"))
    .join(", ");
}

export function minutesNow(now: Date = new Date()): number {
  return now.getHours() * 60 + now.getMinutes();
}

function dueTone(dueKey: string, todayKey: string = toDateKey()): DueTone {
  const days = daysBetween(todayKey, dueKey);
  if (days < 0) return "overdue";
  if (days === 0) return "today";
  return days <= 3 ? "soon" : "later";
}

// "Today", "Tomorrow", "In 3 days", "Carried over", or "Oct 30".
// Earlier due dates read as carried over, never as a count of days behind (see /principles).
function dueLabel(dueKey: string, todayKey: string = toDateKey()): string {
  const days = daysBetween(todayKey, dueKey);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days < 0) return "Carried over";
  if (days < 7) return `In ${days} days`;
  return formatDate(dueKey);
}

// For sentences: "due today", "due tomorrow", "due in 3 days", "due Oct 30", "Carried over from Oct 30"
function dueText(dueKey: string, todayKey: string = toDateKey()): string {
  const days = daysBetween(todayKey, dueKey);
  if (days < 0) return `Carried over from ${formatDate(dueKey)}`;
  if (days === 0) return "due today";
  if (days === 1) return "due tomorrow";
  if (days < 7) return `due in ${days} days`;
  return `due ${formatDate(dueKey)}`;
}

// "today", "yesterday", "3 days ago", or "Oct 30" after a week
function daysAgoText(key: string, todayKey: string = toDateKey()): string {
  const days = daysBetween(key, todayKey);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return days < 7 ? `${days} days ago` : formatDate(key);
}

// Tailwind classes for a due-date chip. Completed tasks use the quiet style.
const DUE_TONE_CLASSES: Record<DueTone, string> = {
  overdue: "bg-warmth/35 text-gray-900 dark:bg-warmth/10 dark:text-warmth-light",
  today: "bg-teal-50 text-teal-700 dark:bg-teal-900/30 dark:text-teal-300",
  soon: "ring-1 ring-teal-600/80 text-teal-700 dark:ring-teal-400 dark:text-teal-300",
  later: "bg-gray-100 text-gray-600 dark:bg-slate-700 dark:text-gray-300"
};

function dueClass(dueKey: string, completed = false, todayKey: string = toDateKey()): string {
  return DUE_TONE_CLASSES[completed ? "later" : dueTone(dueKey, todayKey)];
}

export const dates = {
  toDateKey,
  fromDateKey,
  isDateKey,
  isMonthKey,
  isTimeValue,
  dayOf,
  weekOf,
  weekdayName,
  addDays,
  daysBetween,
  formatDate,
  formatTime,
  toTimeValue,
  fromTimeValue,
  formatDuration,
  formatWeekdays,
  minutesNow,
  dueTone,
  dueLabel,
  dueText,
  daysAgoText,
  dueClass
};
