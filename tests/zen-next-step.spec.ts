import { test, expect } from '@playwright/test';
import { openView } from './nav';

test('Begin focus in Next step starts a session for the shown task, then pauses and resumes it', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const todos = (window as any).Alpine.store('todos');
    todos.addTodo('Read chapter 4', { estimateMinutes: 10 });
  });
  await openView(page, 'zenmode');
  const zen = page.locator('[x-data="zenTodoList"]');
  await expect(zen.getByText('About 10 min')).toBeVisible();

  const focus = zen.getByRole('button', { name: 'Begin focus' });
  await focus.click();
  await expect(zen.getByRole('button', { name: 'Pause' })).toBeVisible();
  expect(await page.evaluate(() => {
    const pomo = (window as any).Alpine.store('pomoState');
    return { running: pomo.isRunning, task: pomo.focusTask?.todo };
  })).toEqual({ running: true, task: 'Read chapter 4' });

  // Wait for the first tick so the timer counts as started and pausing shows "Resume"
  await expect.poll(() => page.evaluate(() => (window as any).Alpine.store('pomoState').started), { timeout: 5000 }).toBe(true);
  await zen.getByRole('button', { name: 'Pause' }).click();
  await expect(zen.getByRole('button', { name: 'Resume' })).toBeVisible();
  await zen.getByRole('button', { name: 'Resume' }).click();
  await expect(zen.getByRole('button', { name: 'Pause' })).toBeVisible();
});

test('Next step shows No estimate yet when unestimated, and Resume only for the same paused focus task', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const todos = (window as any).Alpine.store('todos');
    todos.addTodo('Write summary');
    todos.addTodo('Review slides', { estimateMinutes: 15 });
  });
  await openView(page, 'zenmode');
  const zen = page.locator('[x-data="zenTodoList"]');

  // Unestimated task explicitly shows "No estimate yet"
  await expect(zen.getByText('No estimate yet')).toBeVisible();

  // Start and pause focus on the first task -> shows "Resume"
  await zen.getByRole('button', { name: 'Begin focus' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).Alpine.store('pomoState').started), { timeout: 5000 }).toBe(true);
  await zen.getByRole('button', { name: 'Pause' }).click();
  await expect(zen.getByRole('button', { name: 'Resume' })).toBeVisible();

  // Skipping to a different task flips "Resume" back to "Begin focus"
  await zen.getByRole('button', { name: 'Not now: skip this task' }).click();
  await expect(zen.locator('[x-ref="currentTaskTitle"]')).toHaveText('Review slides');
  await expect(zen.getByRole('button', { name: 'Begin focus' })).toBeVisible();

  // Paused during a break also shows "Begin focus", not "Resume"
  await page.evaluate(() => {
    const pomo = (window as any).Alpine.store('pomoState');
    pomo.toggleBreak(false);
    pomo.timeLeft = pomo.totalTime - 5;
  });
  await expect(zen.getByRole('button', { name: 'Begin focus' })).toBeVisible();
});

test('Next step focus clock reflects the timer face selected in Settings without SVG ID collisions', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    (window as any).Alpine.store('todos').addTodo('Draft release notes', { estimateMinutes: 25 });
  });
  await openView(page, 'zenmode');

  const timer = page.locator('[data-pomo-timer="zenmode"]');

  // Default classic ring
  await expect(timer.locator('svg[viewBox="0 0 100 100"]')).toBeVisible();

  // Switch through every custom face and verify it renders inside Next step with unique tfz-* SVG IDs
  const faces: { id: string; selector: string; svgIdPrefix?: boolean }[] = [
    { id: 'chess', selector: 'svg[viewBox="0 0 320 236"]', svgIdPrefix: true },
    { id: 'apple', selector: 'svg[viewBox="0 0 300 300"]', svgIdPrefix: true },
    { id: 'cat', selector: 'svg.tf-cat', svgIdPrefix: true },
    { id: 'digital', selector: 'svg[viewBox="0 0 320 170"]', svgIdPrefix: true },
    { id: 'nixie', selector: 'svg[viewBox="0 0 340 236"]', svgIdPrefix: true },
    { id: 'flip', selector: '.tf-flip-card' },
    { id: 'hourglass', selector: 'svg[viewBox="0 0 240 300"]', svgIdPrefix: true },
    { id: 'bloom', selector: 'svg[viewBox="0 0 260 300"]' },
  ];

  for (const face of faces) {
    await page.evaluate((style) => {
      (window as any).Alpine.store('settings').update({ timerStyle: style });
    }, face.id);

    await expect(timer.locator(face.selector).first()).toBeVisible();
    await expect(timer.locator('svg[viewBox="0 0 100 100"]')).toHaveCount(0);

    if (face.svgIdPrefix) {
      const ids = await timer.locator('defs [id]').evaluateAll(els => els.map(el => el.id));
      expect(ids.length).toBeGreaterThan(0);
      expect(ids.every(id => id.startsWith('tfz-'))).toBe(true);
    }
  }
});

test('Finishing the last task with focus running pauses the timer and offers Resume or Reset', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    (window as any).Alpine.store('settings').update({ confetti: false });
    (window as any).Alpine.store('todos').addTodo('Only task');
  });
  await openView(page, 'zenmode');
  const zen = page.locator('[x-data="zenTodoList"]');
  await zen.getByRole('button', { name: 'Begin focus' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).Alpine.store('pomoState').started), { timeout: 5000 }).toBe(true);

  await zen.getByRole('button', { name: 'Mark current task as done' }).click();
  const toast = page.locator('[x-data="appToasts"]').locator('div.panel', { hasText: 'All tasks done. Timer paused.' });
  await expect(toast).toBeVisible();
  expect(await page.evaluate(() => (window as any).Alpine.store('pomoState').isRunning)).toBe(false);

  await toast.getByRole('button', { name: 'Resume' }).click();
  await expect(toast).toBeHidden();
  expect(await page.evaluate(() => (window as any).Alpine.store('pomoState').isRunning)).toBe(true);
});

test('Reset from the all-done toast resets the timer to a full session', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    (window as any).Alpine.store('settings').update({ confetti: false });
    (window as any).Alpine.store('todos').addTodo('Only task');
  });
  await openView(page, 'zenmode');
  const zen = page.locator('[x-data="zenTodoList"]');
  await zen.getByRole('button', { name: 'Begin focus' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).Alpine.store('pomoState').started), { timeout: 5000 }).toBe(true);
  await zen.getByRole('button', { name: 'Mark current task as done' }).click();

  const toast = page.locator('[x-data="appToasts"]').locator('div.panel', { hasText: 'All tasks done. Timer paused.' });
  await toast.getByRole('button', { name: 'Reset' }).click();
  await expect(toast).toBeHidden();
  expect(await page.evaluate(() => {
    const pomo = (window as any).Alpine.store('pomoState');
    return { running: pomo.isRunning, full: pomo.timeLeft === pomo.totalTime };
  })).toEqual({ running: false, full: true });
});
