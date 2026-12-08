import { test, expect, type Page } from '@playwright/test';
import { openView } from './nav';

async function openEmpty(page: Page, theme: 'light' | 'dark' = 'light') {
  await page.addInitScript((t) => {
    if (sessionStorage.getItem('companion-seeded')) return;
    sessionStorage.setItem('companion-seeded', '1');
    localStorage.clear();
    localStorage.setItem('theme', t);
  }, theme);
  await page.goto('/');
}

async function expectLoadedSprite(locator: ReturnType<Page['locator']>, expectedSrc: string) {
  await expect(locator).toBeVisible();
  await expect(locator).toHaveAttribute('aria-hidden', 'true');
  const img = locator.locator('img');
  await expect(img).toHaveAttribute('src', expectedSrc);
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
}

test('Koke appears in Overview empty plan, Next step empty/all-done, Close the day finished view, and 404 — never on active tasks', async ({ page }) => {
  await openEmpty(page, 'light');

  // 1. Overview empty plan
  const overviewCompanion = page.locator('[x-data="dashboard"] .zen-companion--idle').first();
  await expectLoadedSprite(overviewCompanion, '/mascot/koke-idle-sheet.png');

  // 2. Close the day finished view (rest mood)
  await page.getByRole('button', { name: 'Close the day', exact: true }).filter({ visible: true }).first().click();
  const closeDialog = page.getByRole('dialog', { name: 'Close the day' });
  await expect(closeDialog.locator('.zen-companion--rest')).toBeHidden();
  await closeDialog.getByRole('button', { name: 'Close the day', exact: true }).click();
  await expectLoadedSprite(closeDialog.locator('.zen-companion--rest'), '/mascot/koke-rest-sheet.png');
  await closeDialog.getByRole('button', { name: 'Done', exact: true }).click();

  // 3. Next step empty state (idle mood)
  await openView(page, 'zenmode');
  const zen = page.locator('[x-data="zenTodoList"]');
  await expectLoadedSprite(zen.locator('.zen-companion--idle'), '/mascot/koke-idle-sheet.png');
  await expect(zen.locator('.zen-companion--rest')).toBeHidden();

  // Adding an active task hides the companion so active focus stays uncluttered
  await page.evaluate(() => {
    (window as any).Alpine.store('todos').addTodo('Sketch garden layout');
  });
  await expect(zen.locator('.zen-companion:visible')).toHaveCount(0);

  // Completing the task shows the resting companion on "That's everything for now."
  await zen.getByRole('button', { name: 'Mark current task as done' }).click();
  await expectLoadedSprite(zen.locator('.zen-companion--rest'), '/mascot/koke-rest-sheet.png');

  // 4. 404 page
  await page.goto('/does-not-exist');
  await expectLoadedSprite(page.locator('article .zen-companion--idle'), '/mascot/koke-idle-sheet.png');
});

test('Koke locks to Frame 0 with no animation under prefers-reduced-motion: reduce', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/does-not-exist');

  const companion = page.locator('article .zen-companion--idle');
  await expectLoadedSprite(companion, '/mascot/koke-idle-sheet.png');

  const motion = await companion.evaluate((el) => {
    const breath = el.querySelector('.zen-companion-breath')!;
    const strip = el.querySelector('.zen-companion-strip')!;
    return {
      breathAnim: getComputedStyle(breath).animationName,
      breathTransform: getComputedStyle(breath).transform,
      stripAnim: getComputedStyle(strip).animationName,
      stripTransform: getComputedStyle(strip).transform,
    };
  });

  expect(motion).toEqual({
    breathAnim: 'none',
    breathTransform: 'none',
    stripAnim: 'none',
    stripTransform: 'none',
  });
});
