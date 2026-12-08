import { test, expect } from '@playwright/test';

const SEEDED_TODOS = [
  { id: 'done-1', todo: 'Archived draft', completed: true, isCluster: false, isPinned: false, parentId: null, createdAt: '2026-01-01T08:00:00Z', completedAt: '2026-01-01T09:00:00Z' },
  { id: 'open-1', todo: 'First open task', completed: false, isCluster: false, isPinned: false, parentId: null, createdAt: '2026-01-01T10:00:00Z' },
  { id: 'done-2', todo: 'Finished review', completed: true, isCluster: false, isPinned: false, parentId: null, createdAt: '2026-01-01T11:00:00Z', completedAt: '2026-01-01T12:00:00Z' },
  { id: 'open-2', todo: 'Second open task', completed: false, isCluster: false, isPinned: false, parentId: null, createdAt: '2026-01-01T13:00:00Z' },
  { id: 'done-3', todo: 'Old cleanup', completed: true, isCluster: false, isPinned: false, parentId: null, createdAt: '2026-01-01T14:00:00Z', completedAt: '2026-01-01T15:00:00Z' },
];

test('reordering open tasks in Tasks skips hidden completed siblings', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 900 });
  await page.addInitScript((todos) => {
    if (sessionStorage.getItem('seeded')) return;
    localStorage.setItem('todos', JSON.stringify(todos));
    localStorage.setItem('activeTab', 'taskmanager');
    sessionStorage.setItem('seeded', '1');
  }, SEEDED_TODOS);

  await page.goto('/');

  const inbox = page.locator('.cluster-card', { has: page.getByRole('heading', { name: 'Inbox', exact: true }) });
  const openRows = inbox.locator('.task-item:not(#done-inbox .task-item)');
  await expect(openRows).toHaveCount(2);
  await expect(openRows.nth(0)).toHaveAttribute('data-task-id', 'open-1');
  await expect(openRows.nth(1)).toHaveAttribute('data-task-id', 'open-2');

  // First open task has Move up disabled even with a completed task above it
  const firstRow = inbox.locator('.task-item[data-task-id="open-1"]');
  await firstRow.getByRole('button', { name: 'More actions for First open task' }).click();
  await expect(firstRow.getByRole('menuitem', { name: 'Move up' })).toBeDisabled();
  await expect(firstRow.getByRole('menuitem', { name: 'Move down' })).toBeEnabled();
  await page.keyboard.press('Escape');

  // Second open task has Move down disabled even with a completed task below it
  const secondRow = inbox.locator('.task-item[data-task-id="open-2"]');
  await secondRow.getByRole('button', { name: 'More actions for Second open task' }).click();
  await expect(secondRow.getByRole('menuitem', { name: 'Move down' })).toBeDisabled();
  await expect(secondRow.getByRole('menuitem', { name: 'Move up' })).toBeEnabled();

  // Clicking Move up skips the hidden completed sibling in one click
  await secondRow.getByRole('menuitem', { name: 'Move up' }).click();
  await expect(openRows.nth(0)).toHaveAttribute('data-task-id', 'open-2');
  await expect(openRows.nth(1)).toHaveAttribute('data-task-id', 'open-1');
  await expect(page.locator('[aria-live="polite"]').filter({ hasText: 'Moved to position 1 of 2 in Inbox' })).toBeAttached();

  // Alt+ArrowDown moves it back below First open task in one keypress
  await openRows.nth(0).focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(openRows.nth(0)).toHaveAttribute('data-task-id', 'open-1');
  await expect(openRows.nth(1)).toHaveAttribute('data-task-id', 'open-2');
  await expect(page.locator('[aria-live="polite"]').filter({ hasText: 'Moved to position 2 of 2 in Inbox' })).toBeAttached();
});

const SORTED_SEEDED_TODOS = [
  { id: 'c-work', todo: 'Work', completed: false, isCluster: true, isPinned: false, parentId: null, createdAt: '2026-11-20T08:00:00Z' },
  { id: 't-later', todo: 'Draft roadmap', completed: false, isCluster: false, isPinned: false, parentId: null, dueDate: '2026-12-05', createdAt: '2026-11-20T09:00:00Z' },
  { id: 't-overdue', todo: 'Fix billing retry', completed: false, isCluster: false, isPinned: false, parentId: null, dueDate: '2026-11-28', createdAt: '2026-11-20T09:01:00Z' },
  { id: 't-undated', todo: 'Clean up backlog', completed: false, isCluster: false, isPinned: false, parentId: null, createdAt: '2026-11-20T09:02:00Z' },
];

test('reordering is blocked under Carried over first sort while cross-cluster moves still work', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 1050 });
  await page.addInitScript((todos) => {
    if (sessionStorage.getItem('sorted-seeded')) return;
    localStorage.setItem('todos', JSON.stringify(todos));
    localStorage.setItem('activeTab', 'taskmanager');
    sessionStorage.setItem('sorted-seeded', '1');
  }, SORTED_SEEDED_TODOS);

  await page.goto('/');

  const inbox = page.locator('.cluster-card', { has: page.getByRole('heading', { name: 'Inbox', exact: true }) });
  const openRows = inbox.locator('.task-item:not(#done-inbox .task-item)');
  const liveRegion = page.locator('[x-data="taskManagerPage"] > p[role="status"][aria-live="polite"]');
  const getInboxStoreOrder = () =>
    page.evaluate(() =>
      (window as unknown as { Alpine: { store(name: string): { items: Array<{ id: string; isCluster: boolean; parentId: string | null }> } } })
        .Alpine.store('todos')
        .items.filter(t => !t.isCluster && t.parentId === null)
        .map(t => t.id)
    );

  // Switch to "Carried over first": visual order is overdue -> later -> undated
  await page.getByRole('button', { name: 'Carried over first' }).click();
  await expect(openRows).toHaveCount(3);
  await expect(openRows.nth(0)).toHaveAttribute('data-task-id', 't-overdue');
  await expect(openRows.nth(1)).toHaveAttribute('data-task-id', 't-later');
  await expect(openRows.nth(2)).toHaveAttribute('data-task-id', 't-undated');
  expect(await getInboxStoreOrder()).toEqual(['t-later', 't-overdue', 't-undated']);

  // Alt+ArrowDown and Alt+ArrowUp do not mutate store order or announce a move
  const overdueRow = inbox.locator('.task-item[data-task-id="t-overdue"]');
  await overdueRow.focus();
  await page.keyboard.press('Alt+ArrowDown');
  expect(await getInboxStoreOrder()).toEqual(['t-later', 't-overdue', 't-undated']);
  await expect(openRows.nth(0)).toHaveAttribute('data-task-id', 't-overdue');
  await expect(liveRegion).toHaveText('');
  await page.keyboard.press('Alt+ArrowUp');
  expect(await getInboxStoreOrder()).toEqual(['t-later', 't-overdue', 't-undated']);
  await expect(liveRegion).toHaveText('');

  // Both Move up and Move down are disabled in the row action sheet
  await overdueRow.getByRole('button', { name: 'More actions for Fix billing retry' }).click();
  await expect(overdueRow.getByRole('menuitem', { name: 'Move up' })).toBeDisabled();
  await expect(overdueRow.getByRole('menuitem', { name: 'Move down' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(overdueRow.getByRole('menu')).toBeHidden();

  // Cross-cluster move via # picker still works under Carried over first
  await overdueRow.focus();
  await page.keyboard.press('#');
  await page.getByRole('menuitem', { name: 'Move to cluster Work' }).click();
  await expect(openRows).toHaveCount(2);
  await expect(liveRegion).toContainText('in Work');

  // Switching back to My order restores manual order and re-enables Move up/down and Alt+Arrow
  await page.getByRole('button', { name: 'My order' }).click();
  await expect(openRows.nth(0)).toHaveAttribute('data-task-id', 't-later');
  await expect(openRows.nth(1)).toHaveAttribute('data-task-id', 't-undated');

  const undatedRow = inbox.locator('.task-item[data-task-id="t-undated"]');
  await undatedRow.getByRole('button', { name: 'More actions for Clean up backlog' }).click();
  await expect(undatedRow.getByRole('menuitem', { name: 'Move up' })).toBeEnabled();
  await undatedRow.getByRole('menuitem', { name: 'Move up' }).click();
  await expect(openRows.nth(0)).toHaveAttribute('data-task-id', 't-undated');
  await expect(openRows.nth(1)).toHaveAttribute('data-task-id', 't-later');
});

test('dragging a task under Carried over first blocks same-cluster reorder but allows cross-cluster drop', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript((todos) => {
    if (sessionStorage.getItem('sorted-drag-seeded')) return;
    localStorage.setItem('todos', JSON.stringify(todos));
    localStorage.setItem('activeTab', 'taskmanager');
    sessionStorage.setItem('sorted-drag-seeded', '1');
  }, SORTED_SEEDED_TODOS);

  await page.goto('/');

  const inbox = page.locator('.cluster-card', { has: page.getByRole('heading', { name: 'Inbox', exact: true }) });
  const work = page.locator('.cluster-card[id="item-c-work"]');
  const liveRegion = page.locator('[x-data="taskManagerPage"] > p[role="status"][aria-live="polite"]');
  const getInboxStoreOrder = () =>
    page.evaluate(() =>
      (window as unknown as { Alpine: { store(name: string): { items: Array<{ id: string; isCluster: boolean; parentId: string | null }> } } })
        .Alpine.store('todos')
        .items.filter(t => !t.isCluster && t.parentId === null)
        .map(t => t.id)
    );

  await page.getByRole('button', { name: 'Carried over first' }).click();

  // Same-cluster drag onto the lower half of a sibling row (afterId) does not mutate store order or announce
  const overdueHandle = inbox.locator('.task-item[data-task-id="t-overdue"] [data-drag-handle]');
  const undatedRow = inbox.locator('.task-item[data-task-id="t-undated"]');
  const undatedBox = await undatedRow.boundingBox();
  expect(undatedBox).not.toBeNull();
  await overdueHandle.dragTo(undatedRow, {
    targetPosition: { x: undatedBox!.width / 2, y: undatedBox!.height - 4 }
  });
  expect(await getInboxStoreOrder()).toEqual(['t-later', 't-overdue', 't-undated']);
  await expect(liveRegion).toHaveText('');

  // Cross-cluster drag onto the Work cluster still moves the task
  await overdueHandle.dragTo(work);
  await expect(work.locator('.task-item[data-task-id="t-overdue"]')).toBeVisible();
  await expect(liveRegion).toContainText('in Work');
});
