import { fromDateKey, minutesNow, toDateKey } from "./dates";
import type { AutoPlanResult, Planning, ScheduledItem, Todo } from "../stores/todoStore";

interface PlanContext {
  selectedDate: string;
  $store: { todos: {
    autoPlan(date: string, dayCount: number): AutoPlanResult;
    undoAutoPlan(plan: AutoPlanResult): number;
    planning?: Planning;
    openTasks?: Todo[];
    scheduledItems?: ScheduledItem[];
  } };
  lastPlan: AutoPlanResult | null;
  result: string;
}

function todayAvailabilityEnded(todos: PlanContext["$store"]["todos"], selectedDate: string, dayCount: number): boolean {
  if (dayCount !== 1) return false;
  const today = toDateKey();
  const start = selectedDate < today ? today : selectedDate;
  if (start !== today) return false;
  const availability = todos.planning?.availability;
  const openTasks = todos.openTasks;
  if (!availability?.length || !openTasks?.length) return false;
  const planned = new Set((todos.scheduledItems ?? [])
    .filter(({ repeat, date }) => repeat ? !repeat.until || repeat.until >= today : date >= today)
    .map(item => item.taskId));
  const hasUnscheduledTask = openTasks.some(task => task.todo.trim() && !planned.has(task.id));
  if (!hasUnscheduledTask) return false;
  const weekday = fromDateKey(today).getDay();
  const todayWindows = availability.filter(window => window.weekdays.includes(weekday) && window.end > window.start);
  return todayWindows.length > 0 && todayWindows.every(window => window.end <= minutesNow());
}

export function plan(this: PlanContext, dayCount: number) {
  const planned = this.$store.todos.autoPlan(this.selectedDate, dayCount);
  const count = planned.blocks.length;
  if (count) this.lastPlan = planned;
  const days = new Set(planned.blocks.map(item => item.date)).size;
  const previousDue = new Map(planned.dueDates.map(entry => [entry.taskId, entry.dueDate]));
  const movedDueDates = planned.blocks.filter(block => {
    const prev = previousDue.get(block.taskId);
    return prev != null && prev !== block.date;
  }).length;
  const dueNote = movedDueDates
    ? ` Moved ${movedDueDates} due ${movedDueDates === 1 ? 'date' : 'dates'} to match.`
    : '';
  this.result = count
    ? `Planned ${count} ${count === 1 ? 'task' : 'tasks'}${dayCount > 1 ? ` over ${days} ${days === 1 ? 'day' : 'days'}` : ''}.${dueNote}`
    : todayAvailabilityEnded(this.$store.todos, this.selectedDate, dayCount)
      ? "Nothing to plan: today's free hours have ended. Try another day or Plan 7 days."
      : 'Nothing to plan: no free time left, or every open task already has a block.';
}

export function undo(this: PlanContext) {
  if (!this.lastPlan) return;
  const removed = this.$store.todos.undoAutoPlan(this.lastPlan);
  this.result = `Removed ${removed} planned ${removed === 1 ? 'block' : 'blocks'}.`;
  this.lastPlan = null;
}
