import { test, expect } from '@playwright/test';

const SEEDED_TODOS = [
  { id: 'cluster-work', todo: 'Work', completed: false, isCluster: true, isPinned: false, parentId: null, color: 'teal', createdAt: '2026-11-20T08:00:00.000Z' },
  { id: 'cluster-home', todo: 'Home', completed: false, isCluster: true, isPinned: false, parentId: null, color: 'amber', createdAt: '2026-11-20T08:05:00.000Z' },
  { id: 'task-inbox', todo: 'Draft release notes', completed: false, isCluster: false, isPinned: false, parentId: null, createdAt: '2026-11-20T09:00:00.000Z' },
  { id: 'task-work', todo: 'Review PR comments', completed: false, isCluster: false, isPinned: false, parentId: 'cluster-work', createdAt: '2026-11-20T09:05:00.000Z' },
];

async function seedTaskManager(page: import('@playwright/test').Page) {
  await page.addInitScript((todos) => {
    if (sessionStorage.getItem('tm-picker-focus-seeded')) return;
    sessionStorage.setItem('tm-picker-focus-seeded', 'true');
    localStorage.clear();
    localStorage.setItem('activeTab', 'taskmanager');
    localStorage.setItem('todos', JSON.stringify(todos));
  }, SEEDED_TODOS);
  await page.goto('/');
  await expect(page.locator('.task-item:visible')).toHaveCount(2);
}

test('cluster picker keeps focus on the moved row across Inbox and clusters', async ({ page }) => {
  await seedTaskManager(page);

  // Move from Inbox to Work via # picker
  const inboxRow = page.locator('.task-item[data-task-id="task-inbox"]');
  await inboxRow.focus();
  await page.keyboard.press('#');

  const menu = page.getByRole('menu', { name: 'Move task to' });
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Move to cluster Work' }).click();
  await expect(menu).toBeHidden();

  const movedToWork = page.locator('#item-cluster-work .task-item[data-task-id="task-inbox"]');
  await expect(movedToWork).toBeVisible();
  await expect(movedToWork).toBeFocused();

  // Keyboard navigation continues immediately from the moved row: # moves Work -> Home
  await page.keyboard.press('#');
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Move to cluster Home' }).click();
  await expect(menu).toBeHidden();

  const movedToHome = page.locator('#item-cluster-home .task-item[data-task-id="task-inbox"]');
  await expect(movedToHome).toBeVisible();
  await expect(movedToHome).toBeFocused();

  // Move from Home back to Inbox via keyboard Enter in the picker
  await page.keyboard.press('#');
  await expect(menu).toBeVisible();
  const inboxOption = menu.getByRole('menuitem', { name: 'Move to Inbox' });
  await inboxOption.focus();
  await page.keyboard.press('Enter');
  await expect(menu).toBeHidden();

  const movedToInbox = page.locator('.cluster-card', { has: page.getByRole('heading', { name: 'Inbox', exact: true }) })
    .locator('.task-item[data-task-id="task-inbox"]');
  await expect(movedToInbox).toBeVisible();
  await expect(movedToInbox).toBeFocused();
});

test('cluster picker restores focus on Escape and keeps focus while searching', async ({ page }) => {
  await seedTaskManager(page);

  const row = page.locator('.task-item[data-task-id="task-work"]');
  await row.focus();
  await page.keyboard.press('#');

  const menu = page.getByRole('menu', { name: 'Move task to' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Move to cluster Home' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(row).toBeFocused();

  // Filter via search, then move the matching row to Home
  await page.getByRole('searchbox', { name: 'Search tasks' }).fill('Review PR');
  await expect(page.locator('.task-item:visible')).toHaveCount(1);

  await row.focus();
  await page.keyboard.press('#');
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Move to cluster Home' }).click();
  await expect(menu).toBeHidden();

  const movedWhileSearching = page.locator('#item-cluster-home .task-item[data-task-id="task-work"]');
  await expect(movedWhileSearching).toBeVisible();
  await expect(movedWhileSearching).toBeFocused();
});

test('moving a completed task into a collapsed Completed section focuses its toggle instead of body', async ({ page }) => {
  await page.addInitScript((todos) => {
    if (sessionStorage.getItem('tm-picker-done-seeded')) return;
    sessionStorage.setItem('tm-picker-done-seeded', 'true');
    localStorage.clear();
    localStorage.setItem('activeTab', 'taskmanager');
    localStorage.setItem('todos', JSON.stringify(todos));
  }, [
    ...SEEDED_TODOS,
    { id: 'task-done', todo: 'Archive old notes', completed: true, completedAt: '2026-11-20T09:10:00.000Z', isCluster: false, isPinned: false, parentId: null, createdAt: '2026-11-20T08:30:00.000Z' },
  ]);
  await page.goto('/');

  // Expand Inbox Completed fold and move the completed task to Work (whose Completed fold is collapsed)
  const inboxDoneToggle = page.locator('button[aria-controls="done-inbox"]');
  await inboxDoneToggle.click();
  const doneRow = page.locator('#done-inbox .task-item[data-task-id="task-done"]');
  await expect(doneRow).toBeVisible();

  await doneRow.focus();
  await page.keyboard.press('#');
  const menu = page.getByRole('menu', { name: 'Move task to' });
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Move to cluster Work' }).click();
  await expect(menu).toBeHidden();

  const workDoneToggle = page.locator('button[aria-controls="done-cluster-work"]');
  await expect(workDoneToggle).toBeVisible();
  await expect(workDoneToggle).toBeFocused();
});
