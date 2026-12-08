import { ALARM_SOUNDS, playAlarmSound, type AlarmSound } from "../lib/sounds";
import { CONFETTI_TRIGGERS, type Milestone } from "../lib/confetti";
import { isDateKey, isMonthKey, isTimeValue } from "../lib/dates";
import { permission, requestPermission } from "../lib/notifications";
import { loadJson, saveJson } from "../lib/storage";
import { applyAccentFavicon } from "../lib/favicon";

export { CONFETTI_TRIGGERS, type Milestone };

// Preferences, saved under "settings" in localStorage. The inline script in
// Layout.astro applies accent, font, and text size before the page paints;
// the matching CSS lives in src/styles/preferences.css.

const ACCENTS = [
  { id: "teal", label: "Teal", swatch: "#036672" },
  { id: "ocean", label: "Ocean", swatch: "#0284c7" },
  { id: "lavender", label: "Lavender", swatch: "#7c3aed" },
  { id: "rose", label: "Rose", swatch: "#be123c" },
  { id: "sunset", label: "Sunset", swatch: "#ea580c" },
  { id: "forest", label: "Forest", swatch: "#059669" },
  { id: "midnight", label: "Midnight", swatch: "#4f46e5" },
  { id: "orchid", label: "Orchid", swatch: "#c026d3" },
  { id: "honey", label: "Honey", swatch: "#b45309" }
] as const;

const FONTS = [
  { id: "inter", label: "Inter", sample: "'Inter Variable', system-ui, sans-serif" },
  { id: "system", label: "System", sample: "system-ui, sans-serif" },
  { id: "rounded", label: "Rounded", sample: "ui-rounded, 'SF Pro Rounded', system-ui, sans-serif" },
  { id: "serif", label: "Serif", sample: "ui-serif, 'Iowan Old Style', Charter, Georgia, serif" },
  { id: "mono", label: "Mono", sample: "ui-monospace, 'SF Mono', Menlo, monospace" },
  { id: "outfit", label: "Outfit", sample: "'Outfit Variable', system-ui, sans-serif" },
  { id: "lexend", label: "Lexend", sample: "'Lexend Variable', system-ui, sans-serif" },
  { id: "atkinson", label: "Atkinson", sample: "'Atkinson Hyperlegible Next Variable', system-ui, sans-serif" }
] as const;

const TEXT_SIZES = [
  { id: "sm", label: "Small" },
  { id: "md", label: "Default" },
  { id: "lg", label: "Large" },
  { id: "xl", label: "Extra large" }
] as const;

// Where the tabs go. The sidebar shows on wide screens; narrow ones keep the top bar.
const NAV_LAYOUTS = [
  { id: "top", label: "Top bar" },
  { id: "side", label: "Sidebar" }
] as const;

// Faces for the Pomodoro timer, drawn in TimerFaces.astro
const TIMER_STYLES = [
  { id: "classic", label: "Classic", hint: "Progress ring" },
  { id: "chess", label: "Chess clock", hint: "Focus against break" },
  { id: "apple", label: "Apple", hint: "Twist kitchen timer" },
  { id: "cat", label: "Cat", hint: "Watches the seconds" },
  { id: "digital", label: "Digital", hint: "Seven-segment LCD" },
  { id: "nixie", label: "Nixie tube", hint: "Glowing neon digits" },
  { id: "flip", label: "Flip", hint: "Split-flap cards" },
  { id: "hourglass", label: "Hourglass", hint: "Sand runs through" },
  { id: "bloom", label: "Bloom", hint: "A plant grows as you focus" }
] as const;

// Dashboard widgets. "stats" is the row of key numbers across the top; the rest go in the
// main or side column, in any order. Widgets in neither list are hidden.
export const DASHBOARD_WIDGETS = [
  { id: "stats", label: "Key numbers", hint: "Open tasks, done today, planned, focus", zone: "top" },
  { id: "plan", label: "Today's plan", hint: "Today's blocks from the schedule", zone: "column" },
  { id: "focus3", label: "Today's Big 3", hint: "Up to 3 starred focus tasks for today", zone: "column" },
  { id: "clusters", label: "Clusters", hint: "Progress for each cluster", zone: "column" },
  { id: "completed", label: "Tasks completed", hint: "The last 7 days", zone: "column" },
  { id: "upnext", label: "Up next", hint: "The next task, with a focus button", zone: "column" },
  { id: "deadlines", label: "Deadlines", hint: "Carried over and the next 14 days", zone: "column" },
  { id: "recent", label: "Recently completed", hint: "Your last few finished tasks", zone: "column" },
  { id: "focus", label: "Focus timer", hint: "Start a focus session from here", zone: "column" },
  { id: "goals", label: "Goals", hint: "Progress on your open goals", zone: "column" },
  { id: "wins", label: "Daily win", hint: "Note one thing that went well today", zone: "column" },
  { id: "notes", label: "Notes", hint: "Pinned and recent notes", zone: "column" },
  { id: "quote", label: "Quote of the day", hint: "A new one each morning", zone: "column" },
  { id: "month", label: "This month", hint: "Days active, tasks finished and focus so far", zone: "column" }
] as const;

// Widgets that were renamed or retired, and what takes their place in a saved layout.
// The Streak widget became "This month": Zen Frame keeps totals, never streaks.
const RENAMED_WIDGETS: Record<string, string> = { streak: "month" };

export interface DashboardLayout {
  top: string[];
  main: string[];
  side: string[];
}

const DEFAULT_DASHBOARD: DashboardLayout = {
  top: ["stats"],
  main: ["plan", "clusters", "completed"],
  side: ["upnext", "deadlines", "recent"]
};

// Next step extras, each a switch under Settings > Next step
const ZEN_OPTIONS = [
  { key: "zenShowCluster", label: "Cluster and position", hint: "Which cluster the task is in, and where" },
  { key: "zenShowDue", label: "Due date", hint: "When the task is due" },
  { key: "zenShowNext", label: "Up next", hint: "The two tasks after this one" },
  { key: "zenShowProgress", label: "Progress bar", hint: "Tasks completed out of all tasks" },
  { key: "showQuotes", label: "Calming quotes", hint: "A quote that changes each time you finish a task" }
] as const;

// Moving scenes behind Zen mode, drawn in ZenBackdrop.astro. All are slow and still under reduced motion.
const ZEN_BACKGROUNDS = [
  { id: "none", label: "None", hint: "Just the card" },
  { id: "glow", label: "Soft glow", hint: "Drifting colored light" },
  { id: "desk", label: "Zen garden", hint: "Raked sand, moss and pine" },
  { id: "koi", label: "Koi pond", hint: "Koi under lily pads" },
  { id: "swirly", label: "Swirly night", hint: "Spirals and stars" },
  { id: "birds", label: "Birds", hint: "Flocks across the sky" },
  { id: "rain", label: "Rainy window", hint: "Rain on the glass" },
  { id: "fireflies", label: "Fireflies", hint: "A meadow at dusk" },
  { id: "aurora", label: "Aurora", hint: "Northern lights over a lake" },
  { id: "sakura", label: "Sakura", hint: "Cherry blossoms drifting" }
] as const;

// Buffer multiplied onto task estimates when scheduling blocks (time-blindness cushion)
export const ESTIMATE_BUFFERS = [
  { id: 1, label: "1× (exact)" },
  { id: 1.25, label: "1.25× (+25%)" },
  { id: 1.5, label: "1.5× (+50%)" }
] as const;

// How many months of "seen" monthly stories to remember
const SEEN_MONTHS_KEPT = 24;

// Minutes before a scheduled block starts that its reminder fires
const BLOCK_LEADS = [0, 5, 10, 15, 30];

const REMINDER_WEEKDAYS = [
  { id: 0, label: "Sunday" },
  { id: 1, label: "Monday" },
  { id: 2, label: "Tuesday" },
  { id: 3, label: "Wednesday" },
  { id: 4, label: "Thursday" },
  { id: 5, label: "Friday" },
  { id: 6, label: "Saturday" }
] as const;

type Accent = typeof ACCENTS[number]["id"];
type Font = typeof FONTS[number]["id"];
type TextSize = typeof TEXT_SIZES[number]["id"];
type TimerStyle = typeof TIMER_STYLES[number]["id"];
type NavLayout = typeof NAV_LAYOUTS[number]["id"];
type ZenBackground = typeof ZEN_BACKGROUNDS[number]["id"];
export type EstimateBuffer = typeof ESTIMATE_BUFFERS[number]["id"];

interface Settings {
  name: string;
  accent: Accent;
  font: Font;
  textSize: TextSize;
  confetti: boolean;
  confettiTrigger: Milestone;
  estimateBuffer: EstimateBuffer;
  navLayout: NavLayout;
  sidebarCollapsed: boolean; // Sidebar shows icons only
  showQuotes: boolean;
  zenShowCluster: boolean;
  zenShowDue: boolean;
  zenShowNext: boolean;
  zenShowProgress: boolean;
  zenBackground: ZenBackground;
  dashboardLayout: DashboardLayout;
  timerStyle: TimerStyle;
  pomoAutoStartBreak: boolean;
  pomoAutoStartFocus: boolean;
  pomoBreathingStart: boolean;
  alarmSound: AlarmSound;
  alarmVolume: number; // 0 to 1
  notifyEnabled: boolean; // Master switch for reminders and alerts
  notifyTimer: boolean; // Pomodoro session finished
  notifyBlocks: boolean; // A scheduled block is about to start
  notifyBlockLead: number; // One of BLOCK_LEADS
  notifyDue: boolean; // Daily summary of tasks due today and carried over
  notifyDueTime: string; // "HH:MM"
  notifyWeeklyCheckIn: boolean; // Opt-in weekly check-in nudge
  notifyWeeklyCheckInDay: number; // 0 = Sunday to 6 = Saturday
  notifyWeeklyCheckInTime: string; // "HH:MM"
  notifyPeopleCheckIn: boolean; // Opt-in mid-week nudge to check in on someone
  notifyPeopleCheckInDay: number; // 0 = Sunday to 6 = Saturday
  notifyPeopleCheckInTime: string; // "HH:MM"
  notifyCloseDay: boolean; // Opt-in evening wrap-up nudge
  notifyCloseDayTime: string; // "HH:MM"
  lastClosedDay: string; // YYYY-MM-DD of last completed Close the Day wrap-up
  lastBackupAt: string; // ISO timestamp of last exported backup
  recapSeenMonths: string[]; // Months ("YYYY-MM") whose monthly story was watched to the end
}

const DEFAULTS: Settings = {
  name: "",
  accent: "teal",
  font: "inter",
  textSize: "md",
  confetti: true,
  confettiTrigger: "cluster",
  estimateBuffer: 1,
  navLayout: "top",
  sidebarCollapsed: false,
  showQuotes: true,
  zenShowCluster: true,
  zenShowDue: true,
  zenShowNext: false,
  zenShowProgress: true,
  zenBackground: "none",
  dashboardLayout: DEFAULT_DASHBOARD,
  timerStyle: "classic",
  pomoAutoStartBreak: false,
  pomoAutoStartFocus: false,
  pomoBreathingStart: false,
  alarmSound: "classic",
  alarmVolume: 0.7,
  notifyEnabled: false,
  notifyTimer: true,
  notifyBlocks: true,
  notifyBlockLead: 5,
  notifyDue: true,
  notifyDueTime: "09:00",
  notifyWeeklyCheckIn: false,
  notifyWeeklyCheckInDay: 0,
  notifyWeeklyCheckInTime: "18:00",
  notifyPeopleCheckIn: false,
  notifyPeopleCheckInDay: 3,
  notifyPeopleCheckInTime: "10:00",
  notifyCloseDay: false,
  notifyCloseDayTime: "17:30",
  lastClosedDay: "",
  lastBackupAt: "",
  recapSeenMonths: []
};

// Known widgets in the right zone, each placed once
function cleanLayout(saved: unknown): DashboardLayout {
  if (!saved || typeof saved !== "object") return structuredClone(DEFAULT_DASHBOARD);
  const placed = new Set<string>();
  const keep = (list: unknown, zone: "top" | "column") => (Array.isArray(list) ? list : [])
    .map(id => (typeof id === "string" && Object.hasOwn(RENAMED_WIDGETS, id) ? RENAMED_WIDGETS[id] : id))
    .filter(id => {
      const widget = DASHBOARD_WIDGETS.find(item => item.id === id);
      if (!widget || widget.zone !== zone || placed.has(id)) return false;
      placed.add(id);
      return true;
    });
  const layout = saved as Partial<DashboardLayout>;
  return { top: keep(layout.top, "top"), main: keep(layout.main, "column"), side: keep(layout.side, "column") };
}

// Valid months, oldest first, the newest ones only. A missing or broken list gives none.
function cleanMonths(saved: unknown): string[] {
  const months = (Array.isArray(saved) ? saved : []).filter((month): month is string => isMonthKey(month));
  return [...new Set<string>(months)].sort().slice(-SEEN_MONTHS_KEPT);
}

function cleanTime(value: unknown, fallback: string): string {
  return isTimeValue(value) ? value : fallback;
}

function cleanWeekday(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 6 ? value : fallback;
}

function cleanBuffer(value: unknown, fallback: EstimateBuffer): EstimateBuffer {
  return ESTIMATE_BUFFERS.some(option => option.id === value) ? value as EstimateBuffer : fallback;
}

function cleanTimestamp(value: unknown): string {
  return typeof value === "string" && value.length > 0 && Number.isFinite(Date.parse(value)) ? value : "";
}

// Keeps only known values, so an old or edited save can't break the page
function loadSettings(): Settings {
  // Valid JSON can still be the wrong shape ("null", "[]", "5"), and reading fields off null throws
  const raw: unknown = loadJson<unknown>("settings", {});
  const saved: Partial<Settings> = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const flag = (value: unknown, fallback: boolean) => typeof value === "boolean" ? value : fallback;
  const pick = <T extends string>(value: unknown, options: readonly { id: T }[], fallback: T): T =>
    options.some(option => option.id === value) ? value as T : fallback;

  return {
    name: typeof saved.name === "string" ? saved.name : DEFAULTS.name,
    accent: pick(saved.accent, ACCENTS, DEFAULTS.accent),
    font: pick(saved.font, FONTS, DEFAULTS.font),
    textSize: pick(saved.textSize, TEXT_SIZES, DEFAULTS.textSize),
    confetti: flag(saved.confetti, DEFAULTS.confetti),
    confettiTrigger: pick(saved.confettiTrigger, CONFETTI_TRIGGERS, DEFAULTS.confettiTrigger),
    estimateBuffer: cleanBuffer(saved.estimateBuffer, DEFAULTS.estimateBuffer),
    navLayout: pick(saved.navLayout, NAV_LAYOUTS, DEFAULTS.navLayout),
    sidebarCollapsed: flag(saved.sidebarCollapsed, DEFAULTS.sidebarCollapsed),
    showQuotes: flag(saved.showQuotes, DEFAULTS.showQuotes),
    zenShowCluster: flag(saved.zenShowCluster, DEFAULTS.zenShowCluster),
    zenShowDue: flag(saved.zenShowDue, DEFAULTS.zenShowDue),
    zenShowNext: flag(saved.zenShowNext, DEFAULTS.zenShowNext),
    zenShowProgress: flag(saved.zenShowProgress, DEFAULTS.zenShowProgress),
    // Older saves had an on/off "zenAmbient" switch, which was the soft glow
    zenBackground: pick(saved.zenBackground, ZEN_BACKGROUNDS, (saved as { zenAmbient?: boolean }).zenAmbient ? "glow" : DEFAULTS.zenBackground),
    dashboardLayout: cleanLayout(saved.dashboardLayout),
    timerStyle: pick(saved.timerStyle, TIMER_STYLES, DEFAULTS.timerStyle),
    pomoAutoStartBreak: flag(saved.pomoAutoStartBreak, DEFAULTS.pomoAutoStartBreak),
    pomoAutoStartFocus: flag(saved.pomoAutoStartFocus, DEFAULTS.pomoAutoStartFocus),
    pomoBreathingStart: flag(saved.pomoBreathingStart, DEFAULTS.pomoBreathingStart),
    alarmSound: pick(saved.alarmSound, ALARM_SOUNDS, DEFAULTS.alarmSound),
    alarmVolume: typeof saved.alarmVolume === "number" && Number.isFinite(saved.alarmVolume) ? Math.min(1, Math.max(0, saved.alarmVolume)) : DEFAULTS.alarmVolume,
    notifyEnabled: flag(saved.notifyEnabled, DEFAULTS.notifyEnabled),
    notifyTimer: flag(saved.notifyTimer, DEFAULTS.notifyTimer),
    notifyBlocks: flag(saved.notifyBlocks, DEFAULTS.notifyBlocks),
    notifyBlockLead: BLOCK_LEADS.includes(saved.notifyBlockLead as number) ? saved.notifyBlockLead as number : DEFAULTS.notifyBlockLead,
    notifyDue: flag(saved.notifyDue, DEFAULTS.notifyDue),
    notifyDueTime: cleanTime(saved.notifyDueTime, DEFAULTS.notifyDueTime),
    notifyWeeklyCheckIn: flag(saved.notifyWeeklyCheckIn, DEFAULTS.notifyWeeklyCheckIn),
    notifyWeeklyCheckInDay: cleanWeekday(saved.notifyWeeklyCheckInDay, DEFAULTS.notifyWeeklyCheckInDay),
    notifyWeeklyCheckInTime: cleanTime(saved.notifyWeeklyCheckInTime, DEFAULTS.notifyWeeklyCheckInTime),
    notifyPeopleCheckIn: flag(saved.notifyPeopleCheckIn, DEFAULTS.notifyPeopleCheckIn),
    notifyPeopleCheckInDay: cleanWeekday(saved.notifyPeopleCheckInDay, DEFAULTS.notifyPeopleCheckInDay),
    notifyPeopleCheckInTime: cleanTime(saved.notifyPeopleCheckInTime, DEFAULTS.notifyPeopleCheckInTime),
    notifyCloseDay: flag(saved.notifyCloseDay, DEFAULTS.notifyCloseDay),
    notifyCloseDayTime: cleanTime(saved.notifyCloseDayTime, DEFAULTS.notifyCloseDayTime),
    lastClosedDay: isDateKey(saved.lastClosedDay) ? saved.lastClosedDay : DEFAULTS.lastClosedDay,
    lastBackupAt: cleanTimestamp(saved.lastBackupAt),
    recapSeenMonths: cleanMonths(saved.recapSeenMonths)
  };
}

export function initSettingsStore() {
  return {
    ...DEFAULTS,
    savedJson: {} as Partial<Record<keyof Settings, string>>,
    accents: ACCENTS,
    fonts: FONTS,
    textSizes: TEXT_SIZES,
    confettiTriggers: CONFETTI_TRIGGERS,
    estimateBuffers: ESTIMATE_BUFFERS,
    navLayouts: NAV_LAYOUTS,
    timerStyles: TIMER_STYLES,
    zenOptions: ZEN_OPTIONS,
    zenBackgrounds: ZEN_BACKGROUNDS,
    alarmSounds: ALARM_SOUNDS,
    blockLeads: BLOCK_LEADS,
    reminderWeekdays: REMINDER_WEEKDAYS,
    // The browser's answer to the notification prompt: "default", "granted", "denied", or "unsupported"
    notificationPermission: "default" as NotificationPermission | "unsupported",

    // Alpine calls init() when the store is registered
    init(): void {
      this.load();
      this.notificationPermission = permission();
      this.apply();
      window.addEventListener("storage", event => {
        if (event.storageArea !== localStorage || (event.key !== null && event.key !== "settings")) return;
        this.load();
        this.apply();
      });
    },

    get firstName(): string {
      return this.name.trim().split(/\s+/)[0] ?? "";
    },

    update(changes: Partial<Settings>): void {
      Object.assign(this, changes);
      this.apply();
      this.save();
    },

    recordBackup(): void {
      this.update({ lastBackupAt: new Date().toISOString() });
    },

    reset(): void {
      // Resets preferences. The name, the reminder switch, last closed day, last backup, and watched recaps are kept.
      this.update({
        ...DEFAULTS,
        dashboardLayout: structuredClone(DEFAULT_DASHBOARD),
        name: this.name,
        notifyEnabled: this.notifyEnabled,
        lastClosedDay: this.lastClosedDay,
        lastBackupAt: this.lastBackupAt,
        recapSeenMonths: this.recapSeenMonths
      });
    },

    setDashboardLayout(layout: DashboardLayout): void {
      this.update({ dashboardLayout: cleanLayout(layout) });
    },

    // A month's story was watched to the end, so its entry on Insights can shrink
    markRecapSeen(month: string): void {
      if (this.recapSeenMonths.includes(month)) return;
      this.update({ recapSeenMonths: cleanMonths([...this.recapSeenMonths, month]) });
    },

    resetDashboardLayout(): void {
      this.setDashboardLayout(structuredClone(DEFAULT_DASHBOARD));
    },

    load(): void {
      const remote = loadSettings();
      for (const key of Object.keys(DEFAULTS) as (keyof Settings)[]) {
        const base = this.savedJson[key];
        if (base === undefined || JSON.stringify(this[key]) === base) {
          Object.assign(this, { [key]: remote[key] });
        }
        this.savedJson[key] = JSON.stringify(remote[key]);
      }
    },

    save(): void {
      this.load();
      const saved = Object.fromEntries(Object.keys(DEFAULTS).map(key => [key, this[key as keyof Settings]]));
      const dirty = (Object.keys(DEFAULTS) as (keyof Settings)[]).some(key => JSON.stringify(this[key]) !== this.savedJson[key]);
      if (dirty && saveJson("settings", saved)) {
        for (const key of Object.keys(DEFAULTS) as (keyof Settings)[]) this.savedJson[key] = JSON.stringify(this[key]);
      }
      this.apply();
    },

    // Turning reminders on asks the browser for permission (it must follow a click).
    // In-app toasts still show if the browser says no.
    async setNotifications(enabled: boolean): Promise<void> {
      if (enabled) this.notificationPermission = await requestPermission();
      this.update({ notifyEnabled: enabled });
    },

    apply(): void {
      const root = document.documentElement;
      root.dataset.accent = this.accent;
      root.dataset.font = this.font;
      root.dataset.textSize = this.textSize;
      root.dataset.nav = this.navLayout;
      root.dataset.sidebar = this.sidebarCollapsed ? "collapsed" : "open";
      applyAccentFavicon();
    },

    playAlarm(sound?: AlarmSound): void {
      playAlarmSound(sound ?? this.alarmSound, this.alarmVolume);
    }
  };
}
