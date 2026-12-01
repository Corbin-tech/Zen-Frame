import { test, expect } from '@playwright/test';

const SITE = 'https://zen-frame.pages.dev';

const INDEXABLE_PAGES = [
  { path: '/', canonical: `${SITE}/`, heading: null },
  { path: '/principles', canonical: `${SITE}/principles`, heading: 'A quieter way to begin.' },
  { path: '/roadmap', canonical: `${SITE}/roadmap`, heading: 'A little space. A path forward.' },
  { path: '/privacy', canonical: `${SITE}/privacy`, heading: 'Your work stays on your device.' },
  { path: '/terms', canonical: `${SITE}/terms`, heading: 'Simple terms for a quiet tool.' },
  { path: '/accessibility', canonical: `${SITE}/accessibility`, heading: 'Readable and navigable by default.' },
];

test('canonical, OG tags, and noindex are emitted correctly across pages', async ({ page }) => {
  for (const { path, canonical } of INDEXABLE_PAGES) {
    await page.goto(path);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', canonical);
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', canonical);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', `${SITE}/og-image.png`);
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  }

  const notFoundRes = await page.goto('/this-page-does-not-exist');
  expect(notFoundRes?.status()).toBe(404);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  await expect(page.locator('meta[property="og:url"]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /This page isn’t here\./ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Return to Zen Frame/ })).toHaveAttribute('href', '/');
});

test('skip-to-content link moves focus past navigation without hiding workspace heading', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto('/');
  await page.keyboard.press('Tab');
  const skipLink = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skipLink).toBeFocused();
  await expect(skipLink).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('#workspace-content')).toBeFocused();
  const clearance = await page.evaluate(() => {
    const header = document.querySelector('main header');
    const content = document.getElementById('workspace-content');
    if (!header || !content) return -1;
    return content.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
  });
  expect(clearance).toBeGreaterThanOrEqual(0);

  await page.goto('/privacy');
  await page.keyboard.press('Tab');
  await expect(skipLink).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#page-content')).toBeFocused();
});

test('legal pages are linked from footer with active state and working feedback', async ({ page }) => {
  for (const { path, label } of [
    { path: '/privacy', label: 'Privacy' },
    { path: '/terms', label: 'Terms' },
    { path: '/accessibility', label: 'Accessibility' },
  ]) {
    await page.goto(path);
    const link = page.locator(`footer nav[aria-label="Legal"] a[href="${path}"]`);
    await expect(link).toHaveText(label);
    await expect(link).toHaveAttribute('aria-current', 'page');
  }

  await page.goto('/accessibility');
  await page.locator('article').getByRole('button', { name: 'Send feedback' }).click();
  const dialog = page.getByRole('dialog', { name: 'Send feedback' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('robots.txt and sitemap.xml are served with all indexable URLs', async ({ request }) => {
  const robotsRes = await request.get('/robots.txt');
  expect(robotsRes.ok()).toBe(true);
  const robotsText = await robotsRes.text();
  expect(robotsText).toContain('User-agent: *');
  expect(robotsText).toContain(`Sitemap: ${SITE}/sitemap.xml`);

  const sitemapRes = await request.get('/sitemap.xml');
  expect(sitemapRes.ok()).toBe(true);
  const sitemapText = await sitemapRes.text();
  for (const { canonical } of INDEXABLE_PAGES) {
    expect(sitemapText).toContain(`<loc>${canonical}</loc>`);
  }
  expect(sitemapText).not.toContain('/404');
});
