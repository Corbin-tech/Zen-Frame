import { test, expect } from '@playwright/test';
import { openView } from './nav';

test('Settings import rejects an empty backup without wiping the workspace', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('__seeded_empty_backup')) return;
    sessionStorage.setItem('__seeded_empty_backup', '1');
    localStorage.clear();
    localStorage.setItem('activeTab', 'board');
    localStorage.setItem('todos', JSON.stringify([
      { id: 't1', todo: 'Keep my workspace', completed: false, parentId: null, isCluster: false }
    ]));
  });

  await page.goto('/');
  const boardView = page.locator('[x-data="board"]');
  await expect(boardView.getByText('Keep my workspace')).toBeVisible();

  await page.getByRole('button', { name: 'Open settings' }).click();
  page.once('dialog', dialog => dialog.accept());

  const fileInput = page.locator('input[type="file"][accept*="json"]');
  await fileInput.setInputFiles({
    name: 'empty-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ app: 'zen-frame', version: 1, data: {} }))
  });

  await expect(page.getByText('This backup does not contain any Zen Frame data to restore.')).toBeVisible();
  await page.getByRole('button', { name: 'Close settings' }).click();
  await expect(boardView.getByText('Keep my workspace')).toBeVisible();
});

test('Board WIP limit badge and warning stay visible when filtering by cluster', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('__seeded_wip_filter')) return;
    sessionStorage.setItem('__seeded_wip_filter', '1');
    localStorage.clear();
    localStorage.setItem('activeTab', 'board');
    localStorage.setItem('boardWipLimit', '1');
    localStorage.setItem('todos', JSON.stringify([
      { id: 'c1', todo: 'Client', completed: false, parentId: null, isCluster: true, color: '#0d9488' },
      { id: 'c2', todo: 'Finance', completed: false, parentId: null, isCluster: true, color: '#d97706' },
      { id: 't1', todo: 'Draft proposal', completed: false, parentId: 'c1', isCluster: false, startedAt: '2026-11-30T10:00:00.000Z' },
      { id: 't2', todo: 'Reconcile ledger', completed: false, parentId: 'c2', isCluster: false, startedAt: '2026-11-30T11:00:00.000Z' }
    ]));
  });

  await page.goto('/');
  const doingColumn = page.locator('.board-column').nth(1);
  await expect(doingColumn.getByText('2 / 1', { exact: true })).toBeVisible();
  await expect(doingColumn.getByText('Over your limit of 1. Finish one before starting another.')).toBeVisible();

  await page.getByRole('group', { name: 'Show tasks from' }).getByRole('button', { name: /Client/ }).click();
  await expect(doingColumn.getByText('Draft proposal')).toBeVisible();
  await expect(doingColumn.getByText('Reconcile ledger')).toBeHidden();
  await expect(doingColumn.getByText('2 / 1', { exact: true })).toBeVisible();
  await expect(doingColumn.getByText('Over your limit of 1. Finish one before starting another.')).toBeVisible();

  // With No limit, the In progress count still includes the task the filter hides
  await doingColumn.getByRole('button', { name: 'Set a limit for In progress' }).click();
  await doingColumn.getByLabel('Limit in progress').selectOption('0');
  await expect(doingColumn.locator('.board-column-header').getByText('2', { exact: true })).toBeVisible();
  await expect(doingColumn.getByText(/Over your limit/)).toBeHidden();
});

test('Insights rolls over to the new month after midnight without reloading', async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 10, 30, 23, 58, 0) });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('__seeded_midnight_insights')) return;
    sessionStorage.setItem('__seeded_midnight_insights', '1');
    localStorage.clear();
    localStorage.setItem('activeTab', 'dashboard');
    localStorage.setItem('history', JSON.stringify([
      { taskId: 't1', title: 'Wrap November', clusterId: null, clusterName: '', at: new Date(2026, 10, 30, 14, 0, 0).toISOString() }
    ]));
  });

  await page.goto('/');
  const dashboard = page.locator('[x-data="dashboard"]');
  await expect(dashboard.getByText('Monday, November 30')).toBeVisible();

  // Advance past midnight to December 1, 00:01
  await page.clock.fastForward(3 * 60 * 1000);
  await expect(dashboard.getByText('Tuesday, December 1')).toBeVisible();

  await openView(page, 'insights');
  await expect(page.getByRole('heading', { name: 'Your December in review' })).toBeVisible();
  const options = await page.locator('#recap-month option').allTextContents();
  expect(options).toContain('December 2026 (so far)');
  expect(options).toContain('November 2026');
});

test('Insights heatmap resets keyboard tab stop to today when selected day rolls off the 26-week window', async ({ page }) => {
  // Saturday 2026-11-28 23:58 -> Sunday 2026-11-29 00:01 starts a new week column and drops the oldest week
  await page.clock.install({ time: new Date(2026, 10, 28, 23, 58, 0) });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('__seeded_heatmap_rollover')) return;
    sessionStorage.setItem('__seeded_heatmap_rollover', '1');
    localStorage.clear();
    localStorage.setItem('activeTab', 'insights');
    localStorage.setItem('history', JSON.stringify([
      { taskId: 't1', title: 'Saturday wrap', clusterId: null, clusterName: '', at: new Date(2026, 10, 28, 14, 0, 0).toISOString() }
    ]));
  });

  await page.goto('/');
  await page.getByRole('button', { name: /Details/ }).click();
  const heatmap = page.getByRole('list', { name: 'Activity per day for the last 26 weeks' });
  const firstDay = heatmap.getByRole('listitem').first();
  const oldestLabel = await firstDay.getAttribute('aria-label');
  expect(oldestLabel).toBeTruthy();
  await firstDay.focus();
  await expect(firstDay).toHaveAttribute('tabindex', '0');

  // Roll over into Sunday 2026-11-29 so the previously focused oldest day leaves the 26-week window
  await page.clock.fastForward(3 * 60 * 1000);
  await expect(heatmap.getByRole('listitem', { name: oldestLabel! })).toHaveCount(0);
  const newToday = heatmap.getByRole('listitem', { name: /^Nov 29:/ });
  await expect(newToday).toHaveAttribute('tabindex', '0');
  await expect(heatmap.locator('[role="listitem"][tabindex="0"]')).toHaveCount(1);
});

test('pausing Pomodoro immediately after skipping Breathing Start shows Resume and skips breathing', async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 10, 30, 10, 0, 0) });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('__seeded_immediate_pause')) return;
    sessionStorage.setItem('__seeded_immediate_pause', '1');
    localStorage.clear();
    localStorage.setItem('activeTab', 'pomodoro');
    localStorage.setItem('settings', JSON.stringify({ pomoBreathingStart: true }));
  });

  await page.goto('/');
  const timer = page.locator('[data-pomo-timer="pomodoro"]');
  await timer.getByRole('button', { name: 'Start', exact: true }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  // Freeze the clock right before skipping and advance only 250ms so the dialog
  // finishes closing without letting the 1s timer interval fire.
  await page.clock.pauseAt(new Date(2026, 10, 30, 10, 1, 0));
  await dialog.getByRole('button', { name: 'Skip to focus' }).click();
  await page.clock.runFor(250);
  await expect(dialog).toBeHidden();

  await timer.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(timer).toContainText('25:00');
  const resumeBtn = timer.getByRole('button', { name: 'Resume', exact: true });
  await expect(resumeBtn).toBeVisible();

  await resumeBtn.click();
  await expect(dialog).toBeHidden();
  await expect(timer.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
});
