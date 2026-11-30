import { test, expect, type Page } from '@playwright/test';
import { openView } from './nav';

// Touch dragging a block owns the vertical gesture: it must move or resize the
// block rather than being taken over as a timeline scroll.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function touchDrag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const session = await page.context().newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: from.x, y: from.y }],
  });
  const steps = 7;
  for (let step = 1; step <= steps; step++) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{
        x: from.x + (to.x - from.x) * step / steps,
        y: from.y + (to.y - from.y) * step / steps,
      }],
    });
    await page.waitForTimeout(16);
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function openScheduleWithBlock(page: Page) {
  await page.clock.setFixedTime(new Date(2026, 10, 20, 9));
  await page.addInitScript(() => {
    localStorage.setItem('todos', JSON.stringify([{
      id: 'task', todo: 'Review project brief', completed: false, isCluster: false, isPinned: false,
      parentId: null, createdAt: '2026-11-20T09:00:00.000Z', dueDate: null,
    }]));
    localStorage.setItem('scheduledItems', JSON.stringify([{
      id: 'block', taskId: 'task', date: '2026-11-20', startTimeMinutes: 600, endTimeMinutes: 660,
    }]));
  });
  await page.goto('/');
  await openView(page, 'schedule');
}

async function savedBlock(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('scheduledItems')!)[0]);
}

test('touch-dragging a block moves it instead of scrolling the timeline', async ({ page }) => {
  await openScheduleWithBlock(page);
  const block = page.getByRole('button', { name: /^Review project brief, / });
  await expect(block).toBeVisible();
  const scroller = page.locator('[x-ref="scroller"]').last();
  const initialScrollTop = await scroller.evaluate(element => element.scrollTop);
  const box = await block.boundingBox();
  if (!box) throw new Error('block has no box');

  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await touchDrag(page, start, { x: start.x, y: start.y - 84 });

  await expect.poll(() => savedBlock(page)).toMatchObject({ startTimeMinutes: 510, endTimeMinutes: 570 });
  expect(await scroller.evaluate(element => element.scrollTop)).toBe(initialScrollTop);
});

test('touch-dragging the bottom edge resizes a block instead of scrolling the timeline', async ({ page }) => {
  await openScheduleWithBlock(page);
  const block = page.getByRole('button', { name: /^Review project brief, / });
  await expect(block).toBeVisible();
  const scroller = page.locator('[x-ref="scroller"]').last();
  const initialScrollTop = await scroller.evaluate(element => element.scrollTop);
  const box = await block.boundingBox();
  if (!box) throw new Error('block has no box');

  const start = { x: box.x + box.width / 2, y: box.y + box.height - 10 };
  await touchDrag(page, start, { x: start.x, y: start.y + 66 });

  await expect.poll(() => savedBlock(page)).toMatchObject({ startTimeMinutes: 600, endTimeMinutes: 720 });
  expect(await scroller.evaluate(element => element.scrollTop)).toBe(initialScrollTop);
});
