import { test, expect } from '@playwright/test';
import { openView } from './nav';

test('0-cluster # picker announces instead of trapping an empty menu', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('activeTab', 'taskmanager');
    localStorage.setItem('todos', JSON.stringify([
      { id: 't1', todo: 'Solo inbox task', completed: false, isCluster: false, isPinned: false, parentId: null, createdAt: '2026-11-30T10:00:00Z' }
    ]));
  });
  await page.goto('/');
  const row = page.locator('.task-item[data-task-id="t1"]');
  await row.focus();
  await page.keyboard.press('#');

  await expect(page.getByRole('menu', { name: 'Move task to' })).toBeHidden();
  await expect(page.locator('[role="status"]', { hasText: 'Create a cluster first' })).toHaveCount(1);
});

test.describe('Phone Tasks overflow menu toggle and Move to cluster', () => {
  test.use({ viewport: { width: 390, height: 667 }, hasTouch: true, isMobile: true });

  test('overflow button toggles closed on second click and Move to cluster moves the task', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('activeTab', 'taskmanager');
      localStorage.setItem('todos', JSON.stringify([
        { id: 'c1', todo: 'Work', completed: false, isCluster: true, isPinned: false, parentId: null, color: 'teal', createdAt: '2026-11-30T09:00:00Z' },
        { id: 't1', todo: 'Send invoice', completed: false, isCluster: false, isPinned: false, parentId: null, createdAt: '2026-11-30T10:00:00Z' }
      ]));
    });
    await page.goto('/');

    const overflowBtn = page.getByRole('button', { name: 'More actions for Send invoice' });
    const menu = page.getByRole('menu', { name: 'Actions for Send invoice' });

    await overflowBtn.click();
    await expect(menu).toBeVisible();

    // Second click on ... must close cleanly without immediately re-opening
    await overflowBtn.click();
    await expect(menu).toBeHidden();

    // Open again and use Move to cluster…
    await overflowBtn.click();
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Move to cluster…' }).click();

    const picker = page.getByRole('menu', { name: 'Move task to' });
    await expect(picker).toBeVisible();
    await picker.getByRole('menuitem', { name: 'Move to cluster Work' }).click({ timeout: 3000 });

    await expect(page.locator('#item-c1 .task-item[data-task-id="t1"]')).toBeVisible();
  });
});

test.describe('320px XL text size layout safety', () => {
  test.use({ viewport: { width: 320, height: 667 } });

  test('Dashboard header actions and Settings notification lead stay within 320px at XL text size', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('settings', JSON.stringify({ textSize: 'xl', notifyEnabled: true, notifyBlocks: true }));
    });
    await page.goto('/');

    // Dashboard header buttons wrap inside viewport
    const closeBtn = page.getByRole('button', { name: 'Close the day' });
    const customBtn = page.getByRole('button', { name: 'Customize' });
    for (const btn of [closeBtn, customBtn]) {
      const box = await btn.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x + box!.width).toBeLessThanOrEqual(321);
    }

    // Settings notification lead select stays inside viewport
    await page.locator('header [data-settings-trigger]').click();
    const leadSelect = page.locator('#settings-notify-lead');
    await expect(leadSelect).toBeVisible();
    await leadSelect.scrollIntoViewIfNeeded();
    const selectBox = await leadSelect.boundingBox();
    expect(selectBox).not.toBeNull();
    expect(selectBox!.x + selectBox!.width).toBeLessThanOrEqual(321);
  });
});

test('QuickAdd blocks empty cluster submit and preserves unresolved #tags as title', async ({ page }) => {
  await page.goto('/');
  await openView(page, 'taskmanager');

  await page.keyboard.press('n');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  // Switch to Cluster mode: Add cluster is disabled while empty
  await dialog.getByRole('button', { name: 'Cluster', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Add cluster' })).toBeDisabled();

  // Switch back to Task mode and submit unresolved tag "#PR42"
  await dialog.getByRole('button', { name: 'Task', exact: true }).click();
  await dialog.getByLabel('Task name').fill('#PR42');
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('input[name="task-name"]').first()).toHaveValue('#PR42');
});

test('Board details drawer edits title, estimate, and Big 3; Schedule edits block date and clamps negative duration', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('todos', JSON.stringify([
      { id: 't1', todo: 'Draft brief', completed: false, isCluster: false, isPinned: false, parentId: null, createdAt: '2026-11-30T10:00:00Z' }
    ]));
  });
  await page.goto('/');
  await openView(page, 'board');

  const card = page.locator('.board-card[data-task-id="t1"]');
  await card.getByRole('button', { name: /Edit details for Draft brief/ }).click();
  await card.locator('input[name="board-task-title"]').fill('Finalize brief');
  await card.locator('input[name="board-task-title"]').blur();
  await card.locator('select[name="board-task-estimate"]').selectOption('45');
  await card.getByRole('button', { name: 'Star' }).click();

  await expect(card.locator('p', { hasText: 'Finalize brief' })).toBeVisible();
  await expect(card.locator('span', { hasText: '45 min' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Big 3' })).toHaveAttribute('aria-pressed', 'true');

  // Schedule: create block, verify End < Start shows error without corrupting subsequent duration, and edit Date
  await openView(page, 'schedule');
  await page.getByRole('button', { name: 'Add block' }).click();
  const dialog = page.getByRole('dialog', { name: 'Plan a block' });
  await dialog.getByRole('button', { name: /Finalize brief/ }).click();
  await dialog.locator('#block-start').selectOption('10:00');
  await dialog.locator('#block-end').selectOption('09:00');
  await expect(dialog.getByText('The block must end after it starts.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Add block' })).toBeDisabled();

  // Changing Start restores a positive duration instead of negative length
  await dialog.locator('#block-start').selectOption('11:00');
  await expect(dialog.getByText('The block must end after it starts.')).toBeHidden();
  await expect(dialog.getByRole('button', { name: 'Add block' })).toBeEnabled();

  // Pick tomorrow in Date input and save
  const dateInput = dialog.locator('#block-date');
  await dateInput.fill('2026-12-20');
  await dialog.getByRole('button', { name: 'Add block' }).click();
  await expect(dialog).toBeHidden();

  const savedBlocks = await page.evaluate(() => JSON.parse(localStorage.getItem('scheduledItems') || '[]'));
  expect(savedBlocks).toHaveLength(1);
  expect(savedBlocks[0].date).toBe('2026-12-20');
});

test('Feedback links to GitHub Issues when feedbackEmail is empty and Recap Watch again unpauses', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-15T12:00:00'));
  await page.addInitScript(() => {
    localStorage.setItem('history', JSON.stringify([
      { taskId: 't1', title: 'Task 1', clusterId: null, clusterName: '', dueDate: null, at: '2026-10-05T12:00:00.000Z' }
    ]));
  });
  await page.goto('/');

  // Feedback GitHub Issues link has rel="noopener noreferrer"
  await page.getByRole('button', { name: 'Send feedback' }).click();
  const feedbackDialog = page.getByRole('dialog', { name: 'Send feedback' });
  const issueLink = feedbackDialog.getByRole('link', { name: 'GitHub issue' });
  await expect(issueLink).toBeVisible();
  await expect(issueLink).toHaveAttribute('rel', 'noopener noreferrer');
  await page.keyboard.press('Escape');

  // Recap Watch again resets paused -> false and returns focus inside the dialog
  await openView(page, 'insights');
  await page.getByRole('button', { name: 'Play Stillpoint', exact: true }).click();
  const recap = page.getByRole('dialog', { name: /Stillpoint/ });
  await recap.getByRole('button', { name: 'Pause', exact: true }).click();
  for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
  await recap.getByRole('button', { name: 'Watch again' }).click();
  await expect(recap.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  const focusedInside = await recap.evaluate(el => el.contains(document.activeElement));
  expect(focusedInside).toBe(true);
});
