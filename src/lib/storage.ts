// Reads and writes JSON in localStorage safely, and handles full-app backup/restore.
import { normalizeStoredData } from "./storedData";

const BACKUP_KEYS = [
  "todos",
  "skippedClusters",
  "scheduledItems",
  "planning",
  "history",
  "goals",
  "checkIns",
  "notes",
  "wins",
  "pomoState",
  "pomoSessions",
  "settings",
  "theme",
  "activeTab",
  "boardCluster",
  "boardSort",
  "boardWipLimit",
  "insightsRange",
  "insightsDetails",
  "settingsMore"
] as const;

export type BackupKey = typeof BACKUP_KEYS[number];

const TRANSIENT_CLEAR_ON_RESTORE = ["remindersSent"] as const;

const ARRAY_KEYS = new Set<BackupKey>([
  "todos",
  "skippedClusters",
  "scheduledItems",
  "history",
  "goals",
  "notes",
  "wins",
  "pomoSessions"
]);

const OBJECT_KEYS = new Set<BackupKey>(["planning", "checkIns", "pomoState", "settings"]);
const STRING_KEYS = new Set<BackupKey>(["theme", "activeTab", "boardCluster", "boardSort", "boardWipLimit", "insightsRange", "insightsDetails", "settingsMore"]);

export function loadSessionJson<T>(key: string, fallback: T): T {
  try {
    const saved = sessionStorage.getItem(key);
    return saved ? JSON.parse(saved) : fallback;
  } catch {
    return fallback;
  }
}

export function saveSessionJson(key: string, value: unknown): boolean {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeSession(key: string): boolean {
  try {
    sessionStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

// `fallback` is returned when the read or parse fails, and `missing` when nothing is stored.
// They differ only for a caller that must tell cleared data from unreadable data.
export function loadJson<T>(key: string, fallback: T, missing: T = fallback): T {
  try {
    const saved = localStorage.getItem(key);
    return saved ? normalizeStoredData(key, JSON.parse(saved)) as T : missing;
  } catch {
    console.error(`Could not read "${key}" from storage; starting empty.`);
    return fallback;
  }
}

// For plain string values (theme, activeTab, UI preferences) that aren't JSON
export function loadString(key: string, fallback = ""): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

export function saveJson(key: string, value: unknown): boolean {
  return saveString(key, JSON.stringify(value));
}

export function saveString(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (error) {
    console.error(`Could not save "${key}" to storage:`, error);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("app-toast", {
        detail: { title: "Storage full", body: "Your browser could not save recent changes." }
      }));
    }
    return false;
  }
}

export function exportBackupWithReport(): { json: string; skipped: BackupKey[] } {
  const data: Record<string, unknown> = {};
  const skipped: BackupKey[] = [];
  for (const key of BACKUP_KEYS) {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      skipped.push(key);
      continue;
    }
    if (raw === null) continue;
    if (STRING_KEYS.has(key)) {
      data[key] = raw;
    } else {
      try {
        const value = JSON.parse(raw);
        // Null schedule entries are ignored when the app loads but rejected on import.
        data[key] = key === "scheduledItems" && Array.isArray(value)
          ? value.filter(item => item !== null)
          : value;
      } catch {
        skipped.push(key);
      }
    }
  }
  const payload: Record<string, unknown> = {
    app: "zen-frame",
    version: 1,
    exportedAt: new Date().toISOString(),
    data
  };
  if (skipped.length) payload.skippedKeys = skipped;
  return { json: JSON.stringify(payload, null, 2), skipped };
}

export function exportBackup(): string {
  return exportBackupWithReport().json;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function importBackup(raw: string): { ok: boolean; error?: string; count?: number } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The selected file is not valid JSON." };
  }

  if (!isPlainObject(parsed) || parsed.app !== "zen-frame" || !isPlainObject(parsed.data)) {
    return { ok: false, error: "This file does not look like a Zen Frame backup." };
  }
  if (parsed.version !== 1) {
    return { ok: false, error: "This backup uses an unsupported version." };
  }

  const entries: Array<[BackupKey, unknown]> = [];
  for (const key of BACKUP_KEYS) {
    if (!(key in parsed.data)) continue;
    const value = parsed.data[key];
    if (ARRAY_KEYS.has(key) && !Array.isArray(value)) {
      return { ok: false, error: `Invalid "${key}" data in backup.` };
    }
    if (key === "scheduledItems" && Array.isArray(value) && value.includes(null)) {
      return { ok: false, error: `Invalid "${key}" data in backup.` };
    }
    if (OBJECT_KEYS.has(key) && !isPlainObject(value)) {
      return { ok: false, error: `Invalid "${key}" data in backup.` };
    }
    if (STRING_KEYS.has(key) && typeof value !== "string") {
      return { ok: false, error: `Invalid "${key}" data in backup.` };
    }
    entries.push([key, normalizeStoredData(key, value)]);
  }

  if (!entries.length) {
    return { ok: false, error: "This backup does not contain any Zen Frame data to restore." };
  }

  // Keys that were corrupted and omitted during export should not be deleted on re-import
  const preservedKeys = new Set<string>(
    Array.isArray(parsed.skippedKeys)
      ? parsed.skippedKeys.filter((key): key is string => typeof key === "string")
      : []
  );

  // Keep the current values so a write that fails partway can be rolled back
  const managedKeys: readonly string[] = [...BACKUP_KEYS, ...TRANSIENT_CLEAR_ON_RESTORE];
  let previous: Array<readonly [string, string | null]>;
  try {
    previous = managedKeys.map(key => [key, localStorage.getItem(key)] as const);
  } catch {
    return { ok: false, error: "Your browser storage is unavailable. Nothing was restored." };
  }
  const restoredKeys = new Set<string>(entries.map(([key]) => key));
  try {
    for (const key of BACKUP_KEYS) {
      if (!restoredKeys.has(key) && !preservedKeys.has(key)) localStorage.removeItem(key);
    }
    for (const key of TRANSIENT_CLEAR_ON_RESTORE) {
      localStorage.removeItem(key);
    }
    for (const [key, value] of entries) {
      localStorage.setItem(key, STRING_KEYS.has(key) ? value as string : JSON.stringify(value));
    }
  } catch {
    for (const key of managedKeys) {
      try {
        localStorage.removeItem(key);
      } catch {
        // Best effort if storage is unavailable
      }
    }
    for (const [oldKey, oldValue] of previous) {
      if (oldValue === null) continue;
      try {
        localStorage.setItem(oldKey, oldValue);
      } catch {
        // Best effort: the old value fit before, so this rarely fails
      }
    }
    return { ok: false, error: "Your browser storage is full. Nothing was restored." };
  }

  return { ok: true, count: entries.length };
}
