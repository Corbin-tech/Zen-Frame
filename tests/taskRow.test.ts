import { describe, expect, test, vi } from "vitest";
import { taskRow } from "../src/scripts/taskRow";

function makeTodos(order: string[]) {
  const items = [...order];
  return {
    items,
    shiftTask: vi.fn((taskId: string, direction: -1 | 1) => {
      const i = items.indexOf(taskId);
      const j = i + direction;
      if (i === -1 || j < 0 || j >= items.length) return;
      [items[i], items[j]] = [items[j], items[i]];
    }),
    getTaskPosition: vi.fn((taskId: string) => items.indexOf(taskId) + 1),
    isFirstTask: vi.fn((taskId: string) => items[0] === taskId),
    isLastTask: vi.fn((taskId: string) => items[items.length - 1] === taskId),
    deleteTodo: vi.fn(),
  };
}

describe("taskRow.moveTask", () => {
  test("shifts and announces when reordering is allowed", () => {
    const todos = makeTodos(["a", "b", "c"]);
    const row = Object.assign(taskRow(todos), { $nextTick: vi.fn() });
    const announce = vi.fn();
    const button = { hasAttribute: () => false, focus: vi.fn() } as unknown as HTMLElement;

    row.moveTask({ id: "b" }, -1, button, announce);

    expect(todos.shiftTask).toHaveBeenCalledWith("b", -1);
    expect(todos.items).toEqual(["b", "a", "c"]);
    expect(announce).toHaveBeenCalledTimes(1);
  });

  test("does not mutate order or announce when canReorder is false", () => {
    const todos = makeTodos(["a", "b", "c"]);
    const row = Object.assign(taskRow(todos), { $nextTick: vi.fn() });
    const announce = vi.fn();
    const button = { hasAttribute: () => true, focus: vi.fn() } as unknown as HTMLElement;

    row.moveTask({ id: "b" }, -1, button, announce, false);

    expect(todos.shiftTask).not.toHaveBeenCalled();
    expect(todos.items).toEqual(["a", "b", "c"]);
    expect(announce).not.toHaveBeenCalled();
  });
});
