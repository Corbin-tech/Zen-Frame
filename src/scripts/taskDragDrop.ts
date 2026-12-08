import { draggable, dropTargetForElements } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";

interface AlpineDirectiveUtilities {
  evaluate: (expression: string) => unknown;
  evaluateLater: (expression: string) => (callback: () => void, extras?: { scope?: Record<string, unknown> }) => void;
  cleanup: (callback: () => void) => void;
}

interface AlpineWithDirective {
  directive: (
    name: string,
    handler: (el: HTMLElement, meta: { expression: string }, utils: AlpineDirectiveUtilities) => void
  ) => void;
}

// Alpine directives bind drag and drop when an element is created and
// unbind it when the element is removed, so new tasks need no extra setup.
export function registerTaskDragDrop(Alpine: AlpineWithDirective): void {
  // x-drag-task="task.id": drag the element, by its [data-drag-handle] child if it has one
  Alpine.directive("drag-task", (el, { expression }, { evaluate, cleanup }) => {
    const taskId = evaluate(expression);

    cleanup(draggable({
      element: el,
      dragHandle: el.querySelector<HTMLElement>("[data-drag-handle]") ?? undefined,
      getInitialData: () => ({ taskId }),
      onDragStart: () => el.setAttribute("data-drag-active", "true"),
      onDrop: () => el.removeAttribute("data-drag-active")
    }));
  });

  // x-task-drop="expression": runs the expression with $taskId and $clientY when a task is dropped.
  // While a task is over the element it has [data-drop-active] and gets
  // "task-dragover" ({ taskId, clientY }) and "task-dragleave" events.
  Alpine.directive("task-drop", (el, { expression }, { evaluateLater, cleanup }) => {
    const onDrop = evaluateLater(expression);
    const clientYOf = (location: { current: { input: { clientY: number } } }) => location.current.input.clientY;
    const leave = () => {
      el.removeAttribute("data-drop-active");
      el.dispatchEvent(new CustomEvent("task-dragleave"));
    };
    const dragOver = ({ source, location }: { source: { data: Record<string, unknown> }; location: { current: { input: { clientY: number } } } }) => {
      el.setAttribute("data-drop-active", "");
      el.dispatchEvent(new CustomEvent("task-dragover", {
        detail: { taskId: source.data.taskId, clientY: clientYOf(location) }
      }));
    };

    cleanup(dropTargetForElements({
      element: el,
      canDrop: ({ source }) => typeof source.data.taskId === "string",
      onDragEnter: dragOver,
      onDrag: dragOver,
      onDragLeave: leave,
      onDrop: ({ source, location }) => {
        leave();
        onDrop(() => {}, { scope: { $taskId: source.data.taskId, $clientY: clientYOf(location) } });
      }
    }));
  });
}
