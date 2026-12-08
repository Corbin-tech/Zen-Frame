import { beforeEach, describe, expect, test } from "vitest";
import { buildScheduleIcs } from "../src/lib/icsExport";
import { mergeBackup } from "../src/lib/storage";
import type { ScheduledItem, Todo } from "../src/stores/todoStore";

describe("icsExport (RFC 5545)", () => {
  const todos: Todo[] = [
    { id: "c1", todo: "Biology, Lab; 101", isCluster: true, completed: false, isPinned: false, parentId: null, estimateMinutes: null },
    { id: "t1", todo: "Read chapter 4, notes; draft\\review", isCluster: false, completed: true, isPinned: false, parentId: "c1", estimateMinutes: 45 },
    { id: "t2", todo: "Morning walk", isCluster: false, completed: false, isPinned: false, parentId: null, estimateMinutes: 30 },
    { id: "t3", todo: "Late study", isCluster: false, completed: false, isPinned: false, parentId: null, estimateMinutes: 60 },
  ];

  test("emits valid CRLF VCALENDAR with escaped one-off and repeating RRULE events", () => {
    const items: ScheduledItem[] = [
      { id: "b1", taskId: "t1", date: "2026-11-10", startTimeMinutes: 540, endTimeMinutes: 630 },
      // 2026-11-08 is Sunday; repeating Mon(1), Wed(3), Fri(5) should align first DTSTART to Monday 2026-11-09
      {
        id: "b2",
        taskId: "t2",
        date: "2026-11-08",
        startTimeMinutes: 450,
        endTimeMinutes: 480,
        repeat: { weekdays: [5, 1, 3], until: "2026-12-31", doneDates: ["2026-11-09"] }
      },
      // Midnight end (1440) rolls cleanly to next day 00:00:00
      { id: "b3", taskId: "t3", date: "2026-11-10", startTimeMinutes: 1380, endTimeMinutes: 1440 }
    ];

    const ics = buildScheduleIcs(items, todos, { now: new Date("2026-11-08T12:00:00.000Z") });
    expect(ics.endsWith("\r\n")).toBe(true);
    // Unfold lines for straightforward content checks
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n");
    expect(unfolded).toContain("DTSTAMP:20261108T120000Z\r\n");
    expect(unfolded).toContain("UID:b1@zenframe.local\r\n");
    expect(unfolded).toContain("DTSTART:20261110T090000\r\nDTEND:20261110T103000\r\n");
    expect(unfolded).toContain("SUMMARY:Read chapter 4\\, notes\\; draft\\\\review\r\n");
    expect(unfolded).toContain("DESCRIPTION:Cluster: Biology\\, Lab\\; 101\\nStatus: Completed\r\n");

    expect(unfolded).toContain("UID:b2@zenframe.local\r\n");
    expect(unfolded).toContain("DTSTART:20261109T073000\r\nDTEND:20261109T080000\r\n");
    expect(unfolded).toContain("RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261231T235959\r\n");

    expect(unfolded).toContain("DTSTART:20261110T230000\r\nDTEND:20261111T000000\r\n");
    expect(unfolded).toContain("END:VCALENDAR\r\n");
  });

  test("filters to a single day when dateKey is provided and folds lines over 75 octets", () => {
    const longTask: Todo = {
      id: "t-long",
      todo: "A".repeat(110),
      isCluster: false,
      completed: false,
      isPinned: false,
      parentId: null,
      estimateMinutes: null
    };
    const items: ScheduledItem[] = [
      { id: "b1", taskId: "t-long", date: "2026-11-10", startTimeMinutes: 600, endTimeMinutes: 660 },
      {
        id: "b2",
        taskId: "t2",
        date: "2026-11-01",
        startTimeMinutes: 480,
        endTimeMinutes: 510,
        repeat: { weekdays: [2], until: null, doneDates: ["2026-11-10"] } // Tuesday
      },
      { id: "b3", taskId: "t1", date: "2026-11-11", startTimeMinutes: 600, endTimeMinutes: 660 }
    ];

    const ics = buildScheduleIcs(items, [...todos, longTask], { dateKey: "2026-11-10" });
    const rawLines = ics.split("\r\n").filter(Boolean);
    const encoder = new TextEncoder();
    for (const line of rawLines) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("UID:b1-2026-11-10@zenframe.local");
    expect(unfolded).toContain("UID:b2-2026-11-10@zenframe.local");
    expect(unfolded).toContain("Status: Completed");
    expect(unfolded).not.toContain("RRULE:");
    expect(unfolded).not.toContain("b3");
  });
});

describe("mergeBackup", () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, String(value)); },
      removeItem: (key: string) => { data.delete(key); },
    } as unknown as Storage;
  });

  test("merges keyed lists non-destructively, preserves local items & settings, and sanitizes hierarchy", () => {
    localStorage.setItem("todos", JSON.stringify([
      { id: "c-local", todo: "Local Cluster", isCluster: true, completed: false, isPinned: false, parentId: null },
      { id: "t-shared", todo: "Local version", isCluster: false, completed: false, isPinned: false, parentId: "c-local" }
    ]));
    localStorage.setItem("notes", JSON.stringify([
      { id: "n1", text: "Local note", pinned: true, createdAt: "2026-11-01T10:00:00.000Z", updatedAt: "2026-11-01T10:00:00.000Z" }
    ]));
    localStorage.setItem("checkIns", JSON.stringify({
      "2026-11-02": { week: "2026-11-02", energy: 4, wins: "Local week" }
    }));
    localStorage.setItem("planning", JSON.stringify({
      availability: [{ id: "w-local", weekdays: [1], start: 540, end: 720 }],
      duration: 30,
      gap: 10
    }));
    localStorage.setItem("settings", JSON.stringify({ name: "Local User", estimateBuffer: 1.25 }));
    localStorage.setItem("theme", "dark");
    localStorage.setItem("remindersSent", JSON.stringify({ old: true }));

    const incomingBackup = JSON.stringify({
      app: "zen-frame",
      version: 1,
      data: {
        todos: [
          { id: "t-shared", todo: "Remote duplicate", isCluster: false, completed: true, isPinned: false, parentId: null },
          { id: "t-new", todo: "Incoming task", isCluster: false, completed: false, isPinned: false, parentId: "missing-cluster" }
        ],
        notes: [
          { id: "n2", text: "Incoming note", pinned: false, createdAt: "2026-11-02T10:00:00.000Z", updatedAt: "2026-11-02T10:00:00.000Z" }
        ],
        goals: [
          { id: "g1", title: "Incoming goal" }
        ],
        wins: [
          { id: "win1", date: "2026-11-05", text: "Shipped Wave 4" }
        ],
        checkIns: {
          "2026-11-02": { week: "2026-11-02", energy: 1, wins: "Should not overwrite local" },
          "2026-10-26": { week: "2026-10-26", energy: 5, wins: "Earlier week" }
        },
        history: [
          { taskId: "t-new", at: "2026-11-05T09:00:00.000Z", title: "Incoming task" }
        ],
        pomoSessions: [
          { completedAt: "2026-11-05T10:00:00.000Z", minutes: 25 }
        ],
        planning: {
          availability: [{ id: "w-remote", weekdays: [3], start: 600, end: 780 }],
          duration: 90,
          gap: 30
        },
        settings: { name: "Remote User", estimateBuffer: 1 },
        theme: "light",
        boardSort: "due"
      }
    });

    const result = mergeBackup(incomingBackup);
    expect(result.ok).toBe(true);
    expect(result.added).toBeGreaterThanOrEqual(7);

    const mergedTodos = JSON.parse(localStorage.getItem("todos")!);
    expect(mergedTodos.map((t: Todo) => t.id)).toEqual(["c-local", "t-shared", "t-new"]);
    // Existing item preserved on ID conflict
    expect(mergedTodos.find((t: Todo) => t.id === "t-shared").todo).toBe("Local version");
    // Missing cluster parent sanitized to null
    expect(mergedTodos.find((t: Todo) => t.id === "t-new").parentId).toBeNull();

    expect(JSON.parse(localStorage.getItem("notes")!).map((n: { id: string }) => n.id)).toEqual(["n1", "n2"]);
    expect(JSON.parse(localStorage.getItem("goals")!).map((g: { id: string }) => g.id)).toEqual(["g1"]);
    expect(JSON.parse(localStorage.getItem("wins")!).map((w: { id: string }) => w.id)).toEqual(["win1"]);

    const checkIns = JSON.parse(localStorage.getItem("checkIns")!);
    expect(checkIns["2026-11-02"].wins).toBe("Local week");
    expect(checkIns["2026-10-26"].wins).toBe("Earlier week");

    const planning = JSON.parse(localStorage.getItem("planning")!);
    expect(planning.duration).toBe(30);
    expect(planning.gap).toBe(10);
    expect(planning.availability.map((w: { id: string }) => w.id)).toEqual(["w-local", "w-remote"]);

    // Existing local preferences kept; missing string key adopted
    expect(JSON.parse(localStorage.getItem("settings")!).name).toBe("Local User");
    expect(localStorage.getItem("theme")).toBe("dark");
    expect(localStorage.getItem("boardSort")).toBe("due");
    // Transient reminder cache cleared
    expect(localStorage.getItem("remindersSent")).toBeNull();
  });

  test("rejects invalid payloads and rolls back on storage quota failure", () => {
    localStorage.setItem("todos", JSON.stringify([{ id: "local-1", todo: "Keep me" }]));
    expect(mergeBackup("{bad json").ok).toBe(false);
    expect(JSON.parse(localStorage.getItem("todos")!)).toHaveLength(1);

    const origSetItem = localStorage.setItem;
    localStorage.setItem = (key: string, value: string) => {
      if (key === "notes") throw new Error("QuotaExceededError");
      return origSetItem(key, value);
    };

    const res = mergeBackup(JSON.stringify({
      app: "zen-frame",
      version: 1,
      data: {
        todos: [{ id: "incoming-2", todo: "New" }],
        notes: [{ id: "n1", text: "Boom" }]
      }
    }));
    expect(res.ok).toBe(false);
    expect(JSON.parse(localStorage.getItem("todos")!).map((t: { id: string }) => t.id)).toEqual(["local-1"]);
    expect(localStorage.getItem("notes")).toBeNull();
  });
});
