// RFC 5545 iCalendar (.ics) export for Zen Frame scheduled blocks.
import { addDays, fromDateKey, toDateKey } from "./dates";
import type { ScheduledItem, Todo } from "../stores/todoStore";

const ICS_WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
const CRLF = "\r\n";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

// RFC 5545 section 3.1: fold lines longer than 75 octets with CRLF + single space,
// never splitting a multi-byte UTF-8 sequence.
function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let currentBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    if (currentBytes + chBytes > limit && current) {
      parts.push(current);
      current = " " + ch;
      currentBytes = 1 + chBytes;
      limit = 75;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current) parts.push(current);
  return parts.join(CRLF);
}

function formatUtcStamp(date: Date): string {
  return (
    date.getUTCFullYear() +
    pad2(date.getUTCMonth() + 1) +
    pad2(date.getUTCDate()) +
    "T" +
    pad2(date.getUTCHours()) +
    pad2(date.getUTCMinutes()) +
    pad2(date.getUTCSeconds()) +
    "Z"
  );
}

function formatLocalDateTime(dateKey: string, minutes: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(minutes)));
  const effectiveDate = clamped === 1440 ? addDays(dateKey, 1) : dateKey;
  const effectiveMinutes = clamped === 1440 ? 0 : clamped;
  const hours = Math.floor(effectiveMinutes / 60);
  const mins = effectiveMinutes % 60;
  return `${effectiveDate.replace(/-/g, "")}T${pad2(hours)}${pad2(mins)}00`;
}

function firstMatchingDate(startDateKey: string, weekdays: number[]): string {
  if (!weekdays.length) return startDateKey;
  const set = new Set(weekdays);
  for (let offset = 0; offset < 7; offset += 1) {
    const candidate = addDays(startDateKey, offset);
    if (set.has(fromDateKey(candidate).getDay())) return candidate;
  }
  return startDateKey;
}

function occursOnDate(item: ScheduledItem, dateKey: string): boolean {
  if (!item.repeat) return item.date === dateKey;
  if (dateKey < item.date) return false;
  if (item.repeat.until && dateKey > item.repeat.until) return false;
  return item.repeat.weekdays.includes(fromDateKey(dateKey).getDay());
}

function sanitizeUid(raw: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9._-]/g, "");
  return clean || "block";
}

export interface BuildScheduleIcsOptions {
  /** Export only occurrences on this single local YYYY-MM-DD day. Omit for full schedule. */
  dateKey?: string;
  /** Timestamp used for DTSTAMP (defaults to current time). */
  now?: Date;
}

export function buildScheduleIcs(
  scheduledItems: ScheduledItem[],
  todos: Todo[],
  options: BuildScheduleIcsOptions = {}
): string {
  const { dateKey, now = new Date() } = options;
  const dtstamp = formatUtcStamp(now);
  const todoById = new Map(todos.map(t => [t.id, t]));
  const items = dateKey
    ? scheduledItems.filter(item => occursOnDate(item, dateKey))
    : scheduledItems;

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Zen Frame//Schedule//EN",
    "CALSCALE:GREGORIAN",
    "X-WR-CALNAME:Zen Frame Schedule"
  ];

  for (const item of items) {
    if (item.endTimeMinutes <= item.startTimeMinutes) continue;
    const task = todoById.get(item.taskId);
    const title = (task?.todo || "Scheduled block").trim() || "Scheduled block";
    const cluster = task?.parentId ? todoById.get(task.parentId)?.todo : null;

    const eventDate = dateKey
      ? dateKey
      : item.repeat?.weekdays.length
        ? firstMatchingDate(item.date, item.repeat.weekdays)
        : item.date;

    const uidBase = dateKey ? `${item.id}-${dateKey}` : item.id;
    const details: string[] = [];
    if (cluster) details.push(`Cluster: ${cluster}`);
    const isDone = item.repeat
      ? Boolean(dateKey && item.repeat.doneDates?.includes(dateKey))
      : Boolean(task?.completed);
    if (isDone) details.push("Status: Completed");

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${sanitizeUid(uidBase)}@zenframe.local`);
    lines.push(`DTSTAMP:${dtstamp}`);
    lines.push(`DTSTART:${formatLocalDateTime(eventDate, item.startTimeMinutes)}`);
    lines.push(`DTEND:${formatLocalDateTime(eventDate, item.endTimeMinutes)}`);
    lines.push(`SUMMARY:${escapeIcsText(title)}`);
    if (details.length) {
      lines.push(`DESCRIPTION:${escapeIcsText(details.join("\n"))}`);
    }
    if (!dateKey && item.repeat && item.repeat.weekdays.length) {
      const byDay = [...new Set(item.repeat.weekdays)]
        .filter(d => d >= 0 && d <= 6)
        .sort((a, b) => a - b)
        .map(d => ICS_WEEKDAYS[d])
        .join(",");
      if (byDay) {
        let rrule = `RRULE:FREQ=WEEKLY;BYDAY=${byDay}`;
        if (item.repeat.until) {
          rrule += `;UNTIL=${item.repeat.until.replace(/-/g, "")}T235959`;
        }
        lines.push(rrule);
      }
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.map(foldIcsLine).join(CRLF) + CRLF;
}

export function downloadIcsFile(ics: string, filename = `zen-frame-schedule-${toDateKey()}.ics`): void {
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}
