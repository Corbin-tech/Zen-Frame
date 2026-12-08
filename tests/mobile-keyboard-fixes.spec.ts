import { test, expect } from '@playwright/test';

const SEED_TASKS = [
  { id: 'c1', todo: 'Kitchen', completed: false, isCluster: true, isPinned: false, parentId: null, color: 'teal', createdAt: '2026-11-30T10:00:00Z' },
  { id: 't1', todo: 'Pack dishes', completed: false, isCluster: false, isPinned: false, parentId: 'c1', dueDate: '2026-11-30', createdAt: '2026-11-30T10:01:00Z' },
  { id: 't2', todo: 'Reserve moving van', completed: false, isCluster: false, isPinned: false, parentId: null, createdAt: '2026-11-30T10:02:00Z' },
  { id: 't3', todo: 'Forward mail', completed: false, isCluster: false, isPinned: false, parentId: null, createdAt: '2026-11-30T10:03:00Z' },
];

test.describe('Phone Board card layout', () => {
  test.use({ viewport: { width: 320, height: 667 }, hasTouch: true, isMobile: true });

  test('card action strip sits below title without overlapping on narrow touch screens', async ({ page }) => {
    await page.addInitScript((items) => {
      localStorage.setItem('todos', JSON.stringify(items));
    }, SEED_TASKS);

    await page.goto('/');
    await page.locator('[data-area="library"]').click();
    await page.locator('[data-tab="board"]').click();

    const card = page.locator('.board-card[data-task-id="t1"]');
    await expect(card).toBeVisible();

    const titleBox = await card.locator('p', { hasText: 'Pack dishes' }).boundingBox();
    const editBtnBox = await card.getByRole('button', { name: /Edit due date and cluster for Pack dishes/ }).boundingBox();
    expect(titleBox).not.toBeNull();
    expect(editBtnBox).not.toBeNull();
    // Action strip is in normal flow below the card body, never overlapping the title vertically
    expect(editBtnBox!.y).toBeGreaterThanOrEqual(titleBox!.y + titleBox!.height);
  });
});

test.describe('Phone Tasks overflow menu', () => {
  test.use({ viewport: { width: 320, height: 667 }, hasTouch: true, isMobile: true });

  test('Delete task from the overflow menu keeps focus on an adjacent row', async ({ page }) => {
    await page.addInitScript((items) => {
      localStorage.setItem('todos', JSON.stringify(items));
    }, SEED_TASKS);

    await page.goto('/');
    await page.locator('[data-area="library"]').click();
    await page.locator('[data-tab="taskmanager"]').click();

    await page.getByRole('button', { name: 'More actions for Reserve moving van' }).click();
    await page.getByRole('menu', { name: 'Actions for Reserve moving van' }).getByRole('menuitem', { name: 'Delete task' }).click();
    await expect(page.locator('#item-t2')).toHaveCount(0);
    await expect(page.locator('[data-task-id]:focus')).toHaveCount(1);

    await page.keyboard.press('Control+z');
    await expect(page.locator('#item-t2')).toBeVisible();
  });
});

test('Insights 30-day Details BarCharts use roving tabindex (1 Tab stop per chart)', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-area="library"]').click();
  await page.locator('[data-tab="insights"]').click();

  await page.getByRole('button', { name: 'Details' }).click();

  const charts = page.locator('[role="list"][aria-label*="day"], [role="list"][aria-label*="hour"]');
  const chartCount = await charts.count();
  expect(chartCount).toBeGreaterThanOrEqual(2);

  for (let i = 0; i < chartCount; i++) {
    const list = charts.nth(i);
    if (!(await list.isVisible())) continue;
    const zeroTabs = list.locator('[role="listitem"][tabindex="0"]');
    await expect(zeroTabs).toHaveCount(1);
  }

  // ArrowRight moves roving focus inside one named chart, so the locator cannot drift to another list
  const firstChart = page.getByRole('list', { name: 'Tasks completed per period' });
  const firstBar = firstChart.locator('[role="listitem"]').nth(0);
  const secondBar = firstChart.locator('[role="listitem"]').nth(1);
  await firstBar.focus();
  await expect(firstBar).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(secondBar).toBeFocused();
  await expect(secondBar).toHaveAttribute('tabindex', '0');
  await expect(firstBar).toHaveAttribute('tabindex', '-1');
});

test('Schedule block activates on Space and restores focus on Escape', async ({ page }) => {
  const today = new Date();
  const dateKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  await page.addInitScript(({ items, date }) => {
    localStorage.setItem('todos', JSON.stringify(items));
    localStorage.setItem('scheduledItems', JSON.stringify([
      { id: 'b1', taskId: 't2', date, startTimeMinutes: 600, endTimeMinutes: 660 },
    ]));
  }, { items: SEED_TASKS, date: dateKey });

  await page.goto('/');
  await page.locator('[data-tab="schedule"]').click();

  const block = page.locator('[role="button"]', { hasText: 'Reserve moving van' });
  await expect(block).toBeVisible();
  await expect(block).toHaveCSS('touch-action', 'pan-y');
  await expect(block.locator('.touch-none').first()).toHaveCSS('touch-action', 'none');

  await block.focus();
  await page.keyboard.press('Space');
  const dialog = page.getByRole('dialog', { name: 'Edit block' });
  await expect(dialog).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(block).toBeFocused();

  // Mouse-drag prevention must not stop click-opened modals from restoring focus
  await block.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(block).toBeFocused();
});

test('Schedule block touch drag moves block while checkbox hit area still scrolls', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP touch dispatch requires Chromium');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const swipe = async (x: number, yStart: number, yEnd: number) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: yStart, id: 1 }] });
    for (let step = 1; step <= 8; step++) {
      const y = yStart + ((yEnd - yStart) * step) / 8;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1 }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };

  try {
    const today = new Date();
    const dateKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    await page.addInitScript(({ items, date }) => {
      localStorage.setItem('todos', JSON.stringify(items));
      localStorage.setItem('scheduledItems', JSON.stringify([
        { id: 'b1', taskId: 't2', date, startTimeMinutes: 600, endTimeMinutes: 660 },
      ]));
    }, { items: SEED_TASKS, date: dateKey });

    await page.goto('/');
    await page.locator('[data-tab="schedule"]').click();

    const block = page.locator('[role="button"]', { hasText: 'Reserve moving van' });
    await expect(block).toBeVisible();
    await block.scrollIntoViewIfNeeded();

    // Touch-dragging near the block's right padding moves the block instead of scrolling/cancelling
    const boxBefore = await block.boundingBox();
    if (!boxBefore) throw new Error('block has no bounding box');
    await swipe(boxBefore.x + boxBefore.width - 4, boxBefore.y + boxBefore.height / 2, boxBefore.y + boxBefore.height / 2 + 80);

    await expect.poll(async () => {
      const items = await page.evaluate(() => JSON.parse(localStorage.getItem('scheduledItems') || '[]'));
      return items[0]?.startTimeMinutes;
    }).toBeGreaterThan(600);

    // Touch-swiping over the checkbox's enlarged hit area scrolls the timeline without moving the block
    const startAfterDrag = await page.evaluate(() => JSON.parse(localStorage.getItem('scheduledItems') || '[]')[0].startTimeMinutes);
    const scroller = page.locator('[x-ref="scroller"]');
    const scrollBefore = await scroller.evaluate(el => el.scrollTop);
    const cbBox = await block.getByRole('checkbox').boundingBox();
    if (!cbBox) throw new Error('checkbox has no bounding box');
    await swipe(cbBox.x + cbBox.width / 2, cbBox.y - 6, cbBox.y - 126);

    await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBeGreaterThan(scrollBefore);
    const startAfterSwipe = await page.evaluate(() => JSON.parse(localStorage.getItem('scheduledItems') || '[]')[0].startTimeMinutes);
    expect(startAfterSwipe).toBe(startAfterDrag);
  } finally {
    await context.close();
  }
});

test('Settings restores focus to the visible Sidebar trigger after switching from Top bar', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');

  await page.locator('header [data-settings-trigger]').click();
  const panel = page.getByRole('dialog', { name: 'Settings' });
  await expect(panel).toBeVisible();

  await panel.getByRole('button', { name: 'Sidebar' }).click();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  await expect(page.locator('aside [data-settings-trigger]')).toBeFocused();
});

test('Tasks keyboard flows preserve focus and Ctrl+Z triggers Undo', async ({ page }) => {
  await page.addInitScript((items) => {
    localStorage.setItem('todos', JSON.stringify(items));
  }, SEED_TASKS);

  await page.goto('/');
  await page.locator('[data-area="library"]').click();
  await page.locator('[data-tab="taskmanager"]').click();

  // Quick Add focuses the newly added task row instead of dropping focus to body
  await page.keyboard.press('n');
  const dialog = page.getByRole('dialog', { name: 'New task' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Task name').fill('Buy packing tape');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.locator('[data-task-id]:focus')).toHaveCount(1);

  // Inline title Enter returns focus to the task row instead of body
  const titleInput = page.locator('#item-t2 input[name="task-name"]');
  await titleInput.focus();
  await titleInput.fill('Reserve large moving van');
  await page.keyboard.press('Enter');
  await expect(page.locator('#item-t2')).toBeFocused();

  // Delete keeps focus on an adjacent row and Ctrl+Z immediately restores the deleted task
  await page.locator('#item-t2 button[aria-label="Delete task"]').click();
  await expect(page.locator('#item-t2')).toHaveCount(0);
  await expect(page.locator('[data-task-id]:focus')).toHaveCount(1);

  await page.keyboard.press('Control+z');
  await expect(page.locator('#item-t2')).toBeVisible();

  // Completing via checkbox keeps focus out of body and announces completion
  const checkbox = page.locator('#item-t2 input[name="task-done"]');
  await checkbox.focus();
  await page.keyboard.press('Space');
  const activeTag = await page.evaluate(() => document.activeElement?.tagName);
  expect(activeTag).not.toBe('BODY');
  await expect(page.locator('[role="status"]', { hasText: /Marked Reserve large moving van done/ })).toHaveCount(1);

  // Completing with the x keyboard shortcut uses the same focus and announcement path
  await page.locator('#item-t3').focus();
  await page.keyboard.press('x');
  const activeAfterShortcut = await page.evaluate(() => document.activeElement?.tagName);
  expect(activeAfterShortcut).not.toBe('BODY');
  await expect(page.locator('[role="status"]', { hasText: /Marked Forward mail done/ })).toHaveCount(1);
});

test('Skip link jumps to #workspace-content and global timer pill announces remaining time', async ({ page }) => {
  await page.goto('/');

  const skipLink = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skipLink).toHaveAttribute('href', '#workspace-content');
  await skipLink.focus();
  await expect(skipLink).toBeVisible();
  await skipLink.press('Enter');
  await expect(page.locator('#workspace-content')).toBeFocused();

  // Start the timer and check the global pill's accessible name on another tab
  await page.locator('[data-area="focus"]').click();
  await page.locator('[data-tab="pomodoro"]').click();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.locator('[data-area="today"]').click();

  const pill = page.locator('header button[aria-label*="Pomodoro timer"]');
  await expect(pill).toBeVisible();
  await expect(pill).toHaveAttribute('aria-label', /Pomodoro timer running, \d+:\d{2} remaining\. Open the timer\./);
});
