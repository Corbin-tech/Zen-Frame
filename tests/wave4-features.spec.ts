import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { openView } from './nav';

test('Keyboard shortcuts modal opens with ?, ignores inputs/dialogs, and opens from Settings', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('w4-shortcuts-seeded')) return;
    sessionStorage.setItem('w4-shortcuts-seeded', 'true');
    localStorage.clear();
    localStorage.setItem('activeTab', 'taskmanager');
  });
  await page.goto('/');

  // Typing ? inside a text input must NOT open shortcuts
  const quickInput = page.locator('input[name="new-task"]');
  await quickInput.click();
  await page.keyboard.type('What next?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0);
  await expect(quickInput).toHaveValue('What next?');

  // Blur input to body/button and press ?
  const settingsTrigger = page.getByRole('button', { name: 'Open settings' }).filter({ visible: true }).first();
  await settingsTrigger.focus();
  await page.keyboard.press('?');
  const shortcutsDialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(shortcutsDialog).toBeVisible();
  await expect(shortcutsDialog.getByText('Move between tasks')).toBeVisible();

  // Escape closes and restores focus to the previous button
  await page.keyboard.press('Escape');
  await expect(shortcutsDialog).toBeHidden();
  await expect(settingsTrigger).toBeFocused();

  // Open Settings, press ? (must not open while dialog is open), then click Shortcuts (?)
  await settingsTrigger.click();
  const settingsDialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(settingsDialog).toBeVisible();
  await page.keyboard.press('?');
  await expect(shortcutsDialog).toHaveCount(0);

  await settingsDialog.getByRole('button', { name: 'Shortcuts (?)' }).click();
  await expect(settingsDialog).toBeHidden();
  await expect(shortcutsDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(shortcutsDialog).toBeHidden();
});

test('Estimate buffer in Settings syncs with Auto-plan and cushions Schedule blocks', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('w4-buffer-seeded')) return;
    sessionStorage.setItem('w4-buffer-seeded', 'true');
    localStorage.clear();
    localStorage.setItem('activeTab', 'schedule');
    localStorage.setItem('todos', JSON.stringify([
      { id: 't1', todo: 'Draft spec', completed: false, isCluster: false, isPinned: false, parentId: null, estimateMinutes: 30, createdAt: '2026-11-10T09:00:00.000Z' }
    ]));
  });
  await page.goto('/');

  // Choose +50% estimate buffer in Settings
  await page.getByRole('button', { name: 'Open settings' }).filter({ visible: true }).first().click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('group', { name: 'Estimate buffer' }).getByRole('button', { name: '1.5× (+50%)' }).click();
  await page.keyboard.press('Escape');

  // Opening schedule modal for a 30m task now suggests a 45m block
  await page.getByRole('button', { name: 'Schedule Draft spec' }).click();
  const blockDialog = page.getByRole('dialog', { name: 'Plan a block' });
  await expect(blockDialog).toBeVisible();
  const start = await blockDialog.locator('#block-start').inputValue();
  const end = await blockDialog.locator('#block-end').inputValue();
  const toMins = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
  expect(toMins(end) - toMins(start)).toBe(45);
});

test('Backup health status updates on export and Merge backup preserves existing items', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('w4-backup-seeded')) return;
    sessionStorage.setItem('w4-backup-seeded', 'true');
    localStorage.clear();
    localStorage.setItem('activeTab', 'taskmanager');
    localStorage.setItem('todos', JSON.stringify([
      { id: 'local-1', todo: 'Existing local task', completed: false, isCluster: false, isPinned: false, parentId: null, createdAt: '2026-11-10T09:00:00.000Z' }
    ]));
  });
  await page.goto('/');

  await page.getByRole('button', { name: 'Open settings' }).filter({ visible: true }).first().click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const status = settings.locator('[data-backup-status]');
  await expect(status).toHaveText('No backup exported yet on this browser.');

  // Export backup updates status to today
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    settings.getByRole('button', { name: 'Export backup' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^zen-frame-backup-\d{4}-\d{2}-\d{2}\.json$/);
  await expect(status).toHaveText('Last backup exported today.');

  // Merge a backup containing a new task — existing local task must remain
  const mergePayload = JSON.stringify({
    app: 'zen-frame',
    version: 1,
    data: {
      todos: [
        { id: 'merged-2', todo: 'Merged from phone', completed: false, isCluster: false, isPinned: false, parentId: null }
      ]
    }
  });
  page.once('dialog', d => d.accept());
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    settings.getByRole('button', { name: 'Merge backup' }).click()
  ]);
  await Promise.all([
    page.waitForLoadState('load'),
    chooser.setFiles({
      name: 'phone-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(mergePayload, 'utf-8')
    })
  ]);

  const taskNames = page.locator('input[name="task-name"]').filter({ visible: true });
  await expect(taskNames).toHaveCount(2);
  const values = await taskNames.evaluateAll(els => els.map(el => (el as HTMLInputElement).value));
  expect(values).toContain('Existing local task');
  expect(values).toContain('Merged from phone');
});

test('Schedule Export .ics downloads a valid RFC 5545 calendar file', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('w4-ics-seeded')) return;
    sessionStorage.setItem('w4-ics-seeded', 'true');
    localStorage.clear();
    localStorage.setItem('activeTab', 'schedule');
    localStorage.setItem('todos', JSON.stringify([
      { id: 't1', todo: 'Deep work block', completed: false, isCluster: false, isPinned: false, parentId: null }
    ]));
    localStorage.setItem('scheduledItems', JSON.stringify([
      {
        id: 's1',
        taskId: 't1',
        date: '2026-11-10',
        startTimeMinutes: 540,
        endTimeMinutes: 630,
        repeat: { weekdays: [1, 3], until: null, doneDates: [] }
      }
    ]));
  });
  await page.goto('/');
  await openView(page, 'schedule');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export calendar (.ics)' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^zen-frame-schedule-\d{4}-\d{2}-\d{2}\.ics$/);
  const path = await download.path();
  expect(path).toBeTruthy();
  const content = await readFile(path!, 'utf-8');
  expect(content).toContain('BEGIN:VCALENDAR');
  expect(content).toContain('SUMMARY:Deep work block');
  expect(content).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,WE');
  expect(content).toContain('END:VCALENDAR');
});
