import { test, expect } from '@playwright/test';

test('public pages link to each other and identify the current page', async ({ page }) => {
  await page.goto('/principles');
  const navigation = page.locator('header').getByRole('navigation', { name: 'About Zen Frame' });
  await expect(navigation.getByRole('link', { name: 'Principles' })).toHaveAttribute('aria-current', 'page');
  await navigation.getByRole('link', { name: 'Roadmap' }).click();
  await expect(page).toHaveTitle('Roadmap — Zen Frame');
  await expect(navigation.getByRole('link', { name: 'Roadmap' })).toHaveAttribute('aria-current', 'page');
  await expect(navigation.getByRole('link', { name: 'Principles' })).not.toHaveAttribute('aria-current');
  await page.getByRole('button', { name: 'Share feedback' }).click();
  await expect(page.getByRole('dialog', { name: 'Send feedback' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Send feedback' })).toBeHidden();
});

for (const [link, view] of [['Open Tasks', 'taskmanager'], ['Open Schedule', 'schedule'], ['Open Next step', 'zenmode']]) {
  test(`roadmap ${link} opens the corresponding workspace view`, async ({ page }) => {
    await page.goto('/roadmap');
    await page.getByRole('link', { name: link, exact: true }).click();
    await expect(page.locator(`button[data-tab="${view}"]`)).toHaveAttribute('aria-current', 'page');
  });
}

for (const path of ['/principles', '/roadmap']) {
  for (const font of ['lexend', 'mono']) {
  for (const width of [320, 768, 1440]) {
    test(`${path} fits at ${width}px with large ${font} text and dark mode`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((font) => {
        localStorage.setItem('theme', 'dark');
        localStorage.setItem('settings', JSON.stringify({ font, textSize: 'xl' }));
      }, font);
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('data-font', font);
      await expect(page.locator('html')).toHaveAttribute('data-text-size', 'xl');
      await expect(page.locator('html')).toHaveClass(/dark/);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

      // Check the content too: the layout clips root overflow, which can otherwise hide a regression.
      const overflowing = await page.locator('main').evaluate(main => [...main.querySelectorAll<HTMLElement>('h1, h2, h3, p, a, button')]
        .filter(el => {
          const rect = el.getBoundingClientRect();
          return rect.width && rect.height && !el.closest('.sr-only') && (rect.left < -1 || rect.right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1);
        }).map(el => el.textContent?.trim().slice(0, 60)));
      expect(overflowing).toEqual([]);
    });
  }
  }
}
