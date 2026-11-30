import { test, expect, type Locator, type Page } from '@playwright/test';
import { openView } from './nav';
import type { ViewId } from '../src/lib/nav';

// On phone widths every control offers a 44px target: its own box, or the invisible
// .hit-area around it (a text link, a round check button, a checkbox's label).
// Inline title editors sit inside a row that is already the target, so they are skipped.

const VIEWS: ViewId[] = ['dashboard', 'schedule', 'taskmanager', 'board', 'goals', 'insights', 'pomodoro', 'zenmode'];

async function seed(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.clock.setFixedTime(new Date(2026, 10, 22, 12));
  await page.addInitScript(() => {
    if (sessionStorage.getItem('touch-seeded')) return;
    sessionStorage.setItem('touch-seeded', 'true');
    localStorage.clear();
    localStorage.setItem('todos', JSON.stringify([
      { id: 'c1', todo: 'Biology', isCluster: true, completed: false, isPinned: false, parentId: null, createdAt: '2026-11-01T09:00:00.000Z' },
      { id: 't1', todo: 'Read chapter 4', isCluster: false, completed: false, isPinned: false, parentId: 'c1', createdAt: '2026-11-01T09:00:00.000Z', dueDate: '2026-11-21' },
      { id: 't3', todo: 'Email advisor', isCluster: false, completed: false, isPinned: false, parentId: null, createdAt: '2026-11-01T09:00:00.000Z' },
      { id: 't2', todo: 'Lab write-up', isCluster: false, completed: true, isPinned: false, parentId: 'c1', createdAt: '2026-11-01T09:00:00.000Z', completedAt: '2026-11-22T10:00:00.000Z' }
    ]));
    localStorage.setItem('scheduledItems', JSON.stringify([{ id: 's1', taskId: 't3', date: '2026-11-22', startTimeMinutes: 780, endTimeMinutes: 840 }]));
    localStorage.setItem('goals', JSON.stringify([{ id: 'g1', title: 'Finish the semester well' }]));
    localStorage.setItem('activeTab', 'dashboard');
  });
  await page.goto('/');
}

// Controls in <main> (or another root) whose hit area is under 44px tall
const undersized = (page: Page, root = 'main') => page.locator(root).filter({ visible: true }).first().evaluate(main => {
  const controls = [...main.querySelectorAll<HTMLElement>('button, select, textarea, input:not([type=hidden]):not([type=file]):not([type=range])')];
  return controls.flatMap(el => {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    if (!box.width || !box.height || style.visibility === 'hidden' || el.closest('.sr-only, [aria-hidden="true"], .inline-edit') || el.matches('.inline-edit')) return [];
    // A checkbox counts its wrapping label; anything counts its ::after hit area
    const target = el.matches('input[type=checkbox], input[type=radio]') ? (el.closest('label') ?? el) : el;
    const after = getComputedStyle(target, '::after');
    const hitHeight = Math.max(target.getBoundingClientRect().height, after.content !== 'none' ? parseFloat(after.height) || 0 : 0);
    if (hitHeight >= 43.5) return [];
    return [`${Math.round(hitHeight)}px ${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`];
  });
});

const hitSize = (control: Locator) => control.evaluate(el => {
  const target = el.matches('input[type=checkbox], input[type=radio]') ? (el.closest('label') ?? el) : el;
  const box = target.getBoundingClientRect();
  const after = getComputedStyle(target, '::after');
  const afterBox = after.content === 'none' ? { width: 0, height: 0 } : { width: parseFloat(after.width) || 0, height: parseFloat(after.height) || 0 };
  return { width: Math.max(box.width, afterBox.width), height: Math.max(box.height, afterBox.height) };
});

for (const width of [320, 390]) {
  test(`every control in the core views has a 44px touch target at ${width}px`, async ({ page }) => {
    await seed(page, width);
    for (const view of VIEWS) {
      await openView(page, view);
      expect(await undersized(page), `${view} at ${width}px`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${view} overflows at ${width}px`).toBe(true);
    }
    await page.getByRole('button', { name: 'Open settings' }).filter({ visible: true }).first().click();
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await expect(settings).toBeVisible();
    expect(await undersized(page, '[role="dialog"][aria-labelledby="settings-title"]'), `Settings at ${width}px`).toEqual([]);
  });
}

test('calendar day targets do not overlap at 320px', async ({ page }) => {
  await seed(page, 320);
  await openView(page, 'schedule');
  const overlaps = await page.locator('.grid.grid-cols-7 button').evaluateAll(buttons => {
    const rows = new Map<number, DOMRect[]>();
    for (const button of buttons) {
      const box = button.getBoundingClientRect();
      const key = Math.round(box.y);
      rows.set(key, [...(rows.get(key) ?? []), box]);
    }
    return [...rows.values()].flatMap(row => row.sort((a, b) => a.x - b.x).slice(1).flatMap((box, index) => {
      const previous = row[index];
      return previous.right > box.x + 0.5 ? [`${previous.right - box.x}px overlap`] : [];
    }));
  });
  expect(overlaps).toEqual([]);
});

test('the checkbox hit area does not overlap the task title input', async ({ page }) => {
  await seed(page, 390);
  await openView(page, 'taskmanager');
  const title = page.locator('input[name="task-name"]').filter({ visible: true }).first();
  const box = (await title.boundingBox())!;
  await page.mouse.click(box.x + 2, box.y + box.height / 2);
  await expect(title).toBeFocused();
  await expect(page.locator('input[name="task-done"]').filter({ visible: true }).first()).not.toBeChecked();

  await openView(page, 'goals');
  const goalTitle = page.locator('input[name="goal-title"]').filter({ visible: true }).first();
  const goalBox = (await goalTitle.boundingBox())!;
  await page.mouse.click(goalBox.x + 2, goalBox.y + goalBox.height / 2);
  await expect(goalTitle).toBeFocused();
  await expect(page.locator('input[name="goal-done"]').filter({ visible: true }).first()).not.toBeChecked();
});

test('expanded and conditional controls keep 44px targets', async ({ page }) => {
  await seed(page, 390);

  await openView(page, 'goals');
  const notes = page.getByRole('button', { name: 'Add notes & settings' });
  expect((await hitSize(notes)).height).toBeGreaterThanOrEqual(44);
  await notes.click();
  expect((await hitSize(page.getByRole('button', { name: 'Delete goal' }))).height).toBeGreaterThanOrEqual(44);

  await openView(page, 'taskmanager');
  await page.getByRole('button', { name: 'Completed (1)' }).click();
  expect((await hitSize(page.getByRole('button', { name: 'Clear completed' }).filter({ visible: true }).first())).height).toBeGreaterThanOrEqual(44);
  await page.getByRole('button', { name: 'More actions for Read chapter 4' }).click();
  expect((await hitSize(page.getByRole('menuitem', { name: 'Edit name' }))).height).toBeGreaterThanOrEqual(44);

  await openView(page, 'board');
  await page.getByRole('button', { name: 'Add a task to To do' }).click();
  for (const name of ['Cancel', 'Add']) {
    const size = await hitSize(page.getByRole('button', { name }).filter({ visible: true }).first());
    expect(size.height, name).toBeGreaterThanOrEqual(44);
    expect(size.width, name).toBeGreaterThanOrEqual(44);
  }

  await openView(page, 'schedule');
  const autoPlan = page.getByRole('button', { name: 'Auto-plan' });
  if (await autoPlan.getAttribute('aria-expanded') !== 'true') await autoPlan.click();
  const editHours = page.getByRole('button', { name: /^(Set|Edit) hours$/ });
  if (await editHours.isVisible()) await editHours.click();
  if (!(await page.getByRole('group', { name: 'Days' }).first().isVisible())) {
    await page.getByRole('button', { name: 'Add hours' }).click();
  }
  const monday = page.getByRole('group', { name: 'Days' }).getByRole('button', { name: 'Monday' }).first();
  const mondaySize = await hitSize(monday);
  expect(mondaySize.height).toBeGreaterThanOrEqual(44);
  expect(mondaySize.width).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('the small hit area catches a tap just outside a round check button', async ({ page }) => {
  await seed(page, 390);
  await openView(page, 'board');
  const check = page.getByRole('button', { name: 'Mark Email advisor done' }).filter({ visible: true });
  const box = (await check.boundingBox())!;
  expect(box.height).toBeLessThan(24); // The visible circle stays small
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 + 14);
  await expect(page.getByRole('button', { name: 'Mark Email advisor not done' }).filter({ visible: true })).toBeVisible();
});

test('desktop keeps its compact control rhythm', async ({ page }) => {
  await seed(page, 1280);
  const closeDay = page.getByRole('button', { name: 'Close the day' }).filter({ visible: true });
  expect((await closeDay.boundingBox())!.height).toBeLessThan(40);
  await openView(page, 'insights');
  const range = page.getByRole('group', { name: 'Time range' }).getByRole('button', { name: '30 days' });
  expect((await range.boundingBox())!.height).toBeLessThan(36);
  expect(await range.evaluate(el => getComputedStyle(el, '::after').content)).toBe('none');
});
