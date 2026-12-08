import { test, expect } from '@playwright/test';
import { openView } from './nav';

test('paused recap traps focus and preserves slide navigation and focus return', async ({ page }) => {
  await page.goto('/');
  await openView(page, 'insights');
  const opener = page.getByRole('button', { name: 'Play Stillpoint', exact: true });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: /Stillpoint/ });
  await dialog.getByRole('button', { name: 'Pause', exact: true }).click();
  const play = dialog.getByRole('button', { name: 'Play', exact: true });
  const previous = dialog.getByRole('button', { name: 'Previous slide' });
  const next = dialog.getByRole('button', { name: 'Next slide' });
  await next.focus();
  await page.keyboard.press('Tab');
  await expect(play).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(next).toBeFocused();
  await page.keyboard.press('ArrowRight');
  const watchAgain = dialog.getByRole('button', { name: 'Watch again' });
  await expect(watchAgain).toBeVisible();
  await watchAgain.focus();
  await page.keyboard.press('Tab');
  await expect(play).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(watchAgain).toBeHidden();
  await previous.focus();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

async function seedCompletedTask(page: import('@playwright/test').Page) {
  await page.clock.setFixedTime(new Date('2026-06-17T12:00:00'));
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.clear();
    localStorage.setItem('todos', JSON.stringify([
      { id: 'sample', todo: 'Ship a feature', completed: true, completedAt: '2026-06-16T12:00:00.000Z', isCluster: false, isPinned: false, parentId: null }
    ]));
  });
}

test('closing a watched recap restores focus to the Replay button', async ({ page }) => {
  await seedCompletedTask(page);
  await page.goto('/');
  await openView(page, 'insights');

  const play = page.getByRole('button', { name: 'Play Stillpoint', exact: true });
  const replay = page.getByRole('button', { name: 'Replay', exact: true });
  await expect(play).toBeVisible();
  await expect(replay).toBeHidden();

  // Closing before the last slide leaves the banner visible and returns focus to Play
  await play.click();
  const dialog = page.getByRole('dialog', { name: /Stillpoint/ });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(play).toBeVisible();
  await expect(play).toBeFocused();

  // Watching to the last slide hides the banner and shows Replay; closing must focus Replay
  await play.click();
  await dialog.getByRole('button', { name: 'Pause', exact: true }).click();
  const watchAgain = dialog.getByRole('button', { name: 'Watch again' });
  for (let i = 0; i < 10 && !(await watchAgain.isVisible()); i++) {
    await page.keyboard.press('ArrowRight');
  }
  await expect(watchAgain).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(play).toBeHidden();
  await expect(replay).toBeVisible();
  await expect(replay).toBeFocused();

  // Re-opening from Replay and closing returns focus to Replay
  await replay.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Close Stillpoint', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(replay).toBeFocused();
});

test('overlay opened over a watched recap hands focus return to the Replay button', async ({ page }) => {
  await seedCompletedTask(page);
  await page.goto('/');
  await openView(page, 'insights');

  const play = page.getByRole('button', { name: 'Play Stillpoint', exact: true });
  const replay = page.getByRole('button', { name: 'Replay', exact: true });
  await play.click();

  const dialog = page.getByRole('dialog', { name: /Stillpoint/ });
  await dialog.getByRole('button', { name: 'Pause', exact: true }).click();
  const watchAgain = dialog.getByRole('button', { name: 'Watch again' });
  for (let i = 0; i < 10 && !(await watchAgain.isVisible()); i++) {
    await page.keyboard.press('ArrowRight');
  }
  await expect(watchAgain).toBeVisible();

  await page.evaluate(() => window.dispatchEvent(new CustomEvent('open-settings', { detail: {} })));
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(settings.getByRole('button', { name: 'Close settings' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await expect(replay).toBeFocused();
});

test('closing recap opened without button focus (Safari pointer click) restores Play early and Replay after watching', async ({ page }) => {
  await seedCompletedTask(page);
  await page.goto('/');
  await openView(page, 'insights');

  const play = page.getByRole('button', { name: 'Play Stillpoint', exact: true });
  const replay = page.getByRole('button', { name: 'Replay', exact: true });
  const dialog = page.getByRole('dialog', { name: /Stillpoint/ });

  // Simulate pointer click that leaves document.activeElement on document.body
  await play.evaluate((btn) => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    btn.click();
  });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(play).toBeFocused();

  // Watch to the final slide after a non-focusing click -> must restore focus to Replay
  await play.evaluate((btn) => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    btn.click();
  });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Pause', exact: true }).click();
  const watchAgain = dialog.getByRole('button', { name: 'Watch again' });
  for (let i = 0; i < 10 && !(await watchAgain.isVisible()); i++) {
    await page.keyboard.press('ArrowRight');
  }
  await expect(watchAgain).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(replay).toBeFocused();
});
