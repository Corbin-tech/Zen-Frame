import { test, expect, type Locator, type Page } from '@playwright/test';
import { openView } from './nav';

const HOUR_HEIGHT = 56;
const DAY_START_HOUR = 6;

async function dragChipToHour(page: Page, chip: Locator, grid: Locator, hour: number) {
  const scroller = page.locator('[x-ref="scroller"]');
  const offsetY = (hour - DAY_START_HOUR) * HOUR_HEIGHT + 4;
  await scroller.evaluate((el, y) => {
    el.scrollTop = Math.max(0, y - 120);
  }, offsetY);

  const chipBox = await chip.boundingBox();
  const gridBox = await grid.boundingBox();
  if (!chipBox || !gridBox) throw new Error('Expected chip and timeline grid to be visible');

  const startX = chipBox.x + chipBox.width / 2;
  const startY = chipBox.y + chipBox.height / 2;
  const targetX = gridBox.x + gridBox.width / 2;
  const targetY = gridBox.y + offsetY;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 10, startY, { steps: 3 });
  await page.mouse.move(targetX, targetY, { steps: 10 });
}

test('dragging a task onto the Schedule timeline previews and creates a block matching its estimate', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 10, 20, 8, 30));
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    localStorage.setItem('todos', JSON.stringify([
      {
        id: 't-120', todo: 'Deep architecture spec', completed: false, isCluster: false, isPinned: false,
        parentId: null, createdAt: '2026-11-20T08:00:00.000Z', estimateMinutes: 120,
      },
      {
        id: 't-20', todo: 'Quick triage pass', completed: false, isCluster: false, isPinned: false,
        parentId: null, createdAt: '2026-11-20T08:01:00.000Z', estimateMinutes: 20,
      },
      {
        id: 't-none', todo: 'Unestimated errand', completed: false, isCluster: false, isPinned: false,
        parentId: null, createdAt: '2026-11-20T08:02:00.000Z', estimateMinutes: null,
      },
      {
        id: 't-late', todo: 'Late night writeup', completed: false, isCluster: false, isPinned: false,
        parentId: null, createdAt: '2026-11-20T08:03:00.000Z', estimateMinutes: 120,
      },
    ]));
    localStorage.setItem('scheduledItems', JSON.stringify([]));
    sessionStorage.setItem('seeded', '1');
  });

  await page.goto('/');
  await openView(page, 'schedule');
  // Wait for Schedule's IntersectionObserver initial scrollToFocus() so it cannot race with dragChipToHour
  await expect.poll(() => page.locator('[x-ref="scroller"]').evaluate(el => el.scrollTop)).toBeGreaterThan(0);

  const grid = page.locator('.timeline-grid');
  const preview = grid.locator('div.border-teal-500');

  // 120m estimated task -> previews and drops as a 2-hour block
  const chip120 = page.locator('.schedule-chip', { hasText: 'Deep architecture spec' });
  await dragChipToHour(page, chip120, grid, 9);
  await expect(preview).toBeVisible();
  await expect(preview).toHaveText('9:00 AM – 11:00 AM');
  await page.mouse.up();
  await expect(page.getByRole('button', { name: /^Deep architecture spec, 9:00 AM – 11:00 AM\./ })).toBeVisible();

  // 20m estimated task -> rounds up to the 15m grid (30m)
  const chip20 = page.locator('.schedule-chip', { hasText: 'Quick triage pass' });
  await dragChipToHour(page, chip20, grid, 12);
  await expect(preview).toBeVisible();
  await expect(preview).toHaveText('12:00 PM – 12:30 PM');
  await page.mouse.up();
  await expect(page.getByRole('button', { name: /^Quick triage pass, 12:00 PM – 12:30 PM\./ })).toBeVisible();

  // Unestimated task -> keeps the 60m default length
  const chipNone = page.locator('.schedule-chip', { hasText: 'Unestimated errand' });
  await dragChipToHour(page, chipNone, grid, 13);
  await expect(preview).toBeVisible();
  await expect(preview).toHaveText('1:00 PM – 2:00 PM');
  await page.mouse.up();
  await expect(page.getByRole('button', { name: /^Unestimated errand, 1:00 PM – 2:00 PM\./ })).toBeVisible();

  // 120m task dropped at 11:00 PM -> clamps cleanly at midnight
  const chipLate = page.locator('.schedule-chip', { hasText: 'Late night writeup' });
  await dragChipToHour(page, chipLate, grid, 23);
  await expect(preview).toBeVisible();
  await expect(preview).toHaveText('11:00 PM – 12:00 AM');
  await page.mouse.up();
  await expect(page.getByRole('button', { name: /^Late night writeup, 11:00 PM – 12:00 AM\./ })).toBeVisible();

  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('scheduledItems') ?? '[]'))).toEqual([
    expect.objectContaining({ taskId: 't-120', startTimeMinutes: 540, endTimeMinutes: 660 }),
    expect.objectContaining({ taskId: 't-20', startTimeMinutes: 720, endTimeMinutes: 750 }),
    expect.objectContaining({ taskId: 't-none', startTimeMinutes: 780, endTimeMinutes: 840 }),
    expect.objectContaining({ taskId: 't-late', startTimeMinutes: 1380, endTimeMinutes: 1440 }),
  ]);
});
