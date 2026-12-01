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

async function openScheduleWithBlock(page: Page, endTimeMinutes = 660) {
  await page.clock.setFixedTime(new Date(2026, 10, 20, 9));
  await page.addInitScript((end) => {
    localStorage.setItem('todos', JSON.stringify([{
      id: 'task', todo: 'Review project brief', completed: false, isCluster: false, isPinned: false,
      parentId: null, createdAt: '2026-11-20T09:00:00.000Z', dueDate: null,
    }]));
    localStorage.setItem('scheduledItems', JSON.stringify([{
      id: 'block', taskId: 'task', date: '2026-11-20', startTimeMinutes: 600, endTimeMinutes: end,
    }]));
  }, endTimeMinutes);
  await page.goto('/');
  await openView(page, 'schedule');
  await page.waitForLoadState('networkidle');
  // At the fixed 9 AM time, scrollToFocus puts 8 AM at the top.
  const scroller = page.locator('[x-ref="scroller"]').last();
  await expect.poll(() => scroller.evaluate(element => element.scrollTop)).toBe(112);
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

  const start = { x: box.x + box.width / 2, y: box.y + box.height + 4 };
  await touchDrag(page, start, { x: start.x, y: start.y + 56 });

  await expect.poll(() => savedBlock(page)).toMatchObject({ startTimeMinutes: 600, endTimeMinutes: 720 });
  expect(await scroller.evaluate(element => element.scrollTop)).toBe(initialScrollTop);
});

test('a downward resize drag extends the block by the drag distance', async ({ page }) => {
  await openScheduleWithBlock(page);
  const block = page.getByRole('button', { name: /^Review project brief, / });
  await expect(block).toBeVisible();
  const box = await block.boundingBox();
  if (!box) throw new Error('block has no box');

  const start = { x: box.x + box.width / 2, y: box.y + box.height + 4 };
  await touchDrag(page, start, { x: start.x, y: start.y + 20 });

  await expect.poll(() => savedBlock(page)).toMatchObject({ startTimeMinutes: 600, endTimeMinutes: 675 });
});

test('clicking the colored edge of a block opens its editor', async ({ page }) => {
  await openScheduleWithBlock(page);
  const block = page.getByRole('button', { name: /^Review project brief, / });
  await expect(block).toBeVisible();
  const box = await block.boundingBox();
  if (!box) throw new Error('block has no box');

  await page.mouse.click(box.x + 1, box.y + box.height - 8);

  await expect(page.getByRole('dialog', { name: 'Edit block' })).toBeVisible();
});

test('touch-dragging the colored edge moves the block instead of scrolling', async ({ page }) => {
  await openScheduleWithBlock(page);
  const block = page.getByRole('button', { name: /^Review project brief, / });
  const scroller = page.locator('[x-ref="scroller"]').last();
  const box = await block.boundingBox();
  if (!box) throw new Error('block has no box');

  const start = { x: box.x + 1, y: box.y + box.height - 8 };
  await touchDrag(page, start, { x: start.x, y: start.y - 56 });

  await expect.poll(() => savedBlock(page)).toMatchObject({ startTimeMinutes: 540, endTimeMinutes: 600 });
  await expect.poll(() => scroller.evaluate(element => element.scrollTop)).toBe(112);
});

test('touch-dragging a short block colored edge moves it instead of scrolling', async ({ page }) => {
  await openScheduleWithBlock(page, 630);
  const block = page.getByRole('button', { name: /^Review project brief, / });
  const scroller = page.locator('[x-ref="scroller"]').last();
  const box = await block.boundingBox();
  if (!box) throw new Error('block has no box');

  const start = { x: box.x + 1, y: box.y + box.height - 8 };
  await touchDrag(page, start, { x: start.x, y: start.y - 28 });

  await expect.poll(() => savedBlock(page)).toMatchObject({ startTimeMinutes: 570, endTimeMinutes: 600 });
  await expect.poll(() => scroller.evaluate(element => element.scrollTop)).toBe(112);
});

test('a swipe inside a short block checkbox hit area still scrolls the timeline', async ({ page }) => {
  await openScheduleWithBlock(page, 630);
  const block = page.getByRole('button', { name: /^Review project brief, / });
  const checkbox = block.getByRole('checkbox');
  await expect(checkbox).toBeVisible();
  const scroller = page.locator('[x-ref="scroller"]').last();
  const initialScrollTop = await scroller.evaluate(element => element.scrollTop);
  const blockBox = await block.boundingBox();
  const checkboxBox = await checkbox.boundingBox();
  if (!blockBox || !checkboxBox) throw new Error('block or checkbox has no box');

  const start = { x: checkboxBox.x + checkboxBox.width / 2, y: blockBox.y + blockBox.height - 12 };
  await touchDrag(page, start, { x: start.x, y: start.y + 40 });

  await expect.poll(() => scroller.evaluate(element => element.scrollTop)).toBeLessThan(initialScrollTop);
  await expect.poll(() => savedBlock(page)).toMatchObject({ startTimeMinutes: 600, endTimeMinutes: 630 });
});

test('a swipe starting in the checkbox hit area still scrolls the timeline', async ({ page }) => {
  await openScheduleWithBlock(page);
  const block = page.getByRole('button', { name: /^Review project brief, / });
  const checkbox = block.getByRole('checkbox');
  await expect(checkbox).toBeVisible();
  const scroller = page.locator('[x-ref="scroller"]').last();
  const initialScrollTop = await scroller.evaluate(element => element.scrollTop);
  const blockBox = await block.boundingBox();
  const checkboxBox = await checkbox.boundingBox();
  if (!blockBox || !checkboxBox) throw new Error('block or checkbox has no box');

  const start = { x: checkboxBox.x + checkboxBox.width / 2, y: blockBox.y - 8 };
  await touchDrag(page, start, { x: start.x, y: start.y + 56 });

  await expect.poll(() => scroller.evaluate(element => element.scrollTop)).toBeLessThan(initialScrollTop);
  await expect.poll(() => savedBlock(page)).toMatchObject({ startTimeMinutes: 600, endTimeMinutes: 660 });
});

test('the resize edge leaves a short block checkbox tappable', async ({ page }) => {
  await openScheduleWithBlock(page, 630);
  const block = page.getByRole('button', { name: /^Review project brief, / });
  const checkbox = block.getByRole('checkbox');
  await expect(checkbox).toBeVisible();
  const box = await checkbox.boundingBox();
  if (!box) throw new Error('checkbox has no box');

  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);

  await expect(checkbox).toBeChecked();
  await expect(page.getByRole('dialog', { name: 'Edit block' })).toBeHidden();
});
