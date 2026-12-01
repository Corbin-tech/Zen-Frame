import { test, expect } from '@playwright/test';
import { openView } from './nav';

test('weekly check-in counts a cluster-linked goal at 100% progress', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('todos', JSON.stringify([
      {
        id: 'cluster-calc',
        todo: 'Calculus',
        completed: false,
        isCluster: true,
        isPinned: false,
        parentId: null,
        createdAt: '2026-11-30T10:00:00.000Z',
        color: 'teal',
      },
      {
        id: 'task-calc-1',
        todo: 'Problem set 1',
        completed: true,
        completedAt: '2026-11-30T12:00:00.000Z',
        isCluster: false,
        isPinned: false,
        parentId: 'cluster-calc',
        createdAt: '2026-11-30T10:05:00.000Z',
      },
    ]));
    localStorage.setItem('goals', JSON.stringify([
      {
        id: 'goal-calc',
        title: 'Ace Calculus',
        clusterId: 'cluster-calc',
        progress: 0,
        done: false,
        createdAt: '2026-11-30T10:10:00.000Z',
      },
    ]));
  });

  await page.goto('/');
  await openView(page, 'goals');

  await expect(page.getByRole('checkbox', { name: 'Mark Ace Calculus reached', exact: true })).toBeVisible();
  const checkIn = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Weekly check-in', exact: true }),
  });
  const progressCard = checkIn.getByText('current goal progress', { exact: true }).locator('..');
  await expect(progressCard.getByText('1/1', { exact: true })).toBeVisible();
});

test('auto-plan clears its no-result message when moving to tomorrow and explains ended hours', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 10, 30, 21, 30)); // Monday 9:30 PM
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('todos', JSON.stringify([
      {
        id: 'task-1',
        todo: 'Review lecture notes',
        completed: false,
        isCluster: false,
        isPinned: false,
        parentId: null,
        createdAt: '2026-11-30T10:00:00.000Z',
        estimateMinutes: 45,
      },
    ]));
    localStorage.setItem('planning', JSON.stringify({
      availability: [{ id: 'w1', weekdays: [1, 2, 3, 4, 5], start: 18 * 60, end: 21 * 60 }],
      duration: 45,
      gap: 15,
    }));
    localStorage.setItem('activeTab', 'schedule');
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Auto-plan', exact: true }).click();
  await page.getByRole('button', { name: 'Plan this day', exact: true }).click();

  // The panel shows its result twice: once on screen and once in a live region that is always mounted
  const endedMessage = page.getByRole('status').filter({ hasText: "Nothing to plan: today's free hours have ended. Try another day or Plan 7 days." });
  await expect(endedMessage).toBeVisible();

  await page.getByRole('button', { name: 'Next day' }).click();
  await expect(endedMessage).toBeHidden();

  await page.getByRole('button', { name: 'Plan this day', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Planned 1 task\.$/ })).toBeVisible();
});

test('global New dialog parses task shorthand and shows preview chips', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 10, 30, 14, 0)); // 2026-11-30
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('todos', JSON.stringify([
      {
        id: 'cluster-cs',
        todo: 'CS 101',
        completed: false,
        isCluster: true,
        isPinned: false,
        parentId: null,
        createdAt: '2026-11-30T10:00:00.000Z',
        color: 'teal',
      },
    ]));
  });

  await page.goto('/');
  await page.keyboard.press('n');
  const dialog = page.getByRole('dialog', { name: 'New task' });
  await expect(dialog).toBeVisible();

  await dialog.getByLabel('Task name').fill('Read syllabus tomorrow 30m #"CS 101"');
  const chips = dialog.getByRole('group', { name: 'Recognized from this line' });
  await expect(chips).toBeVisible();
  await expect(chips).toContainText('Tomorrow');
  await expect(chips).toContainText('30 min');
  await expect(chips).toContainText('#CS 101');

  await dialog.getByRole('button', { name: 'Add task', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.clock.fastForward(300);

  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('todos') || '[]'));
  const added = saved.find((item: { isCluster: boolean }) => !item.isCluster);
  expect(added).toMatchObject({
    todo: 'Read syllabus',
    parentId: 'cluster-cs',
    dueDate: '2026-12-01',
    estimateMinutes: 30,
  });

  // Dismissing a shorthand chip keeps the token literal in the title
  await page.keyboard.press('n');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Task name').fill('Prepare for SAT');
  await dialog.getByRole('button', { name: /Keep .* as text/ }).click();
  await dialog.getByRole('button', { name: 'Add task', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.clock.fastForward(300);

  // Explicit "No cluster" selection is not overridden by a cluster tag, and multiple unmatched tags stay in the title
  await page.keyboard.press('n');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Task name').fill('Review #"CS 101" #unmatched1 #unmatched2');
  await dialog.getByLabel('Cluster', { exact: true }).selectOption('cluster-cs');
  await dialog.getByLabel('Cluster', { exact: true }).selectOption('');
  await dialog.getByRole('button', { name: 'Add task', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.clock.fastForward(300);

  const allSaved = await page.evaluate(() => JSON.parse(localStorage.getItem('todos') || '[]'));
  const satTask = allSaved.find((item: { todo: string }) => item.todo === 'Prepare for SAT');
  expect(satTask).toMatchObject({ todo: 'Prepare for SAT', dueDate: null });
  const noClusterTask = allSaved.find((item: { todo: string }) => item.todo.startsWith('Review'));
  expect(noClusterTask).toMatchObject({
    todo: 'Review #unmatched1 #unmatched2',
    parentId: null,
  });
});
