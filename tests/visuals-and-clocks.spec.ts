import { test, expect } from '@playwright/test';

const BACKGROUNDS = ['none', 'glow', 'desk', 'koi', 'swirly', 'birds', 'rain', 'fireflies', 'aurora', 'sakura'] as const;
const TIMER_FACES = ['classic', 'chess', 'apple', 'cat', 'digital', 'nixie', 'flip', 'hourglass', 'bloom'] as const;

test('all Zen backgrounds render cleanly with zero feGaussianBlur filters and pause on reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('vis-bg-seeded')) return;
    sessionStorage.setItem('vis-bg-seeded', 'true');
    localStorage.clear();
    localStorage.setItem('activeTab', 'zenmode');
    localStorage.setItem('todos', JSON.stringify([
      { id: 't1', todo: 'Write calm prose', completed: false, isCluster: false, isPinned: false, parentId: null }
    ]));
  });
  await page.goto('/');

  for (const bg of BACKGROUNDS) {
    await page.evaluate((id) => {
      (window as unknown as { Alpine: { store: (k: string) => Record<string, unknown> } }).Alpine.store('settings').zenBackground = id;
    }, bg);
    await page.waitForTimeout(50);

    const blurCount = await page.locator('.zen-backdrop feGaussianBlur').count();
    expect(blurCount, `Background "${bg}" should not use feGaussianBlur`).toBe(0);

    if (bg !== 'none') {
      await expect(page.locator('.zen-backdrop > :not(template)')).toHaveCount(1);
    } else {
      await expect(page.locator('.zen-backdrop > :not(template)')).toHaveCount(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${bg} overflow`).toBe(true);
  }

  // Reduced motion pauses animated SVG scenes cleanly
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => {
    (window as unknown as { Alpine: { store: (k: string) => Record<string, unknown> } }).Alpine.store('settings').zenBackground = 'aurora';
  });
  const auroraSvg = page.locator('.zen-backdrop svg').first();
  await expect(auroraSvg).toBeVisible();
  await expect.poll(() => auroraSvg.evaluate((el: SVGSVGElement) => el.animationsPaused())).toBe(true);
});

test('all 9 Pomodoro timer faces render cleanly without heavy blurs and support interactive controls', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('vis-clock-seeded')) return;
    sessionStorage.setItem('vis-clock-seeded', 'true');
    localStorage.clear();
    localStorage.setItem('activeTab', 'pomodoro');
  });
  await page.goto('/');

  for (const face of TIMER_FACES) {
    await page.evaluate((id) => {
      (window as unknown as { Alpine: { store: (k: string) => Record<string, unknown> } }).Alpine.store('settings').timerStyle = id;
    }, face);
    await page.waitForTimeout(40);

    // No face should ever use heavy blur filters (stdDeviation > 2.5)
    const heavyBlurs = await page.locator('[data-pomo-timer="pomodoro"] feGaussianBlur').evaluateAll(els =>
      els
        .map(el => Number(el.getAttribute('stdDeviation')?.split(/\s+/)[0] ?? 0))
        .filter(v => v > 2.5)
    );
    expect(heavyBlurs, `Timer face "${face}" has heavy feGaussianBlur`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${face} overflow`).toBe(true);
  }

  // Nixie filament flicker only runs while timer is running
  await page.evaluate(() => {
    (window as unknown as { Alpine: { store: (k: string) => Record<string, unknown> } }).Alpine.store('settings').timerStyle = 'nixie';
  });
  await expect(page.locator('[data-pomo-timer="pomodoro"] .tf-nixie-running')).toHaveCount(0);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('[data-pomo-timer="pomodoro"] .tf-nixie-running').first()).toBeVisible();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.locator('[data-pomo-timer="pomodoro"] .tf-nixie-running')).toHaveCount(0);

  // Nixie colors track the active color scheme ($store.settings.accent)
  const nixieSvg = page.locator('[data-pomo-timer="pomodoro"] svg').first();
  const readNixieColors = () => nixieSvg.evaluate(svg => {
    const lit = svg.querySelectorAll('.tf-nixie-lit text');
    const stop = svg.querySelector('#tf-tube-glow stop');
    const baseStop = svg.querySelector('#tf-base-reflection stop');
    const colon = svg.querySelector('g[filter="url(#tf-neon)"] circle');
    const dot = svg.querySelector('circle[r="2.4"]');
    return {
      haloStroke: getComputedStyle(lit[0]).stroke,
      midFill: getComputedStyle(lit[1]).fill,
      midStroke: getComputedStyle(lit[1]).stroke,
      coreFill: getComputedStyle(lit[2]).fill,
      tubeGlowStop: stop ? getComputedStyle(stop).stopColor : '',
      baseReflectionStop: baseStop ? getComputedStyle(baseStop).stopColor : '',
      colonFill: colon ? getComputedStyle(colon).fill : '',
      dotFill: dot ? getComputedStyle(dot).fill : '',
    };
  });
  const tealColors = await readNixieColors();
  expect(tealColors.haloStroke).toBe('rgb(6, 148, 162)');
  expect(tealColors.midFill).toBe('rgb(126, 220, 226)');
  expect(tealColors.midStroke).toBe('rgb(22, 189, 202)');
  expect(tealColors.coreFill).toBe('rgb(175, 236, 239)');
  expect(tealColors.tubeGlowStop).toBe('rgb(22, 189, 202)');
  expect(tealColors.baseReflectionStop).toBe('rgb(22, 189, 202)');
  expect(tealColors.colonFill).toBe('rgb(126, 220, 226)');
  expect(tealColors.dotFill).toBe('rgb(22, 189, 202)');

  await page.evaluate(() => {
    const settings = (window as unknown as { Alpine: { store: (k: string) => { update: (c: Record<string, unknown>) => void } } }).Alpine.store('settings');
    settings.update({ accent: 'rose' });
  });
  const roseColors = await readNixieColors();
  expect(roseColors.haloStroke).toBe('rgb(244, 63, 94)');
  expect(roseColors.midFill).toBe('rgb(253, 164, 175)');
  expect(roseColors.midStroke).toBe('rgb(251, 113, 133)');
  expect(roseColors.coreFill).toBe('rgb(254, 205, 211)');
  expect(roseColors.tubeGlowStop).toBe('rgb(251, 113, 133)');
  expect(roseColors.baseReflectionStop).toBe('rgb(251, 113, 133)');
  expect(roseColors.colonFill).toBe('rgb(253, 164, 175)');
  expect(roseColors.dotFill).toBe('rgb(251, 113, 133)');

  // Apple and Cat timers have no ground shadows
  await page.evaluate(() => {
    (window as unknown as { Alpine: { store: (k: string) => Record<string, unknown> } }).Alpine.store('settings').timerStyle = 'apple';
  });
  await expect(page.locator('[data-pomo-timer="pomodoro"] #tf-apple-shadow')).toHaveCount(0);

  await page.evaluate(() => {
    (window as unknown as { Alpine: { store: (k: string) => Record<string, unknown> } }).Alpine.store('settings').timerStyle = 'cat';
  });
  await expect(page.locator('[data-pomo-timer="pomodoro"] #tf-cat-shadow')).toHaveCount(0);

  // Chess clock has no dial glow rings or running lamp halo even while running, and active plunger hands over Focus -> Break
  await page.evaluate(() => {
    (window as unknown as { Alpine: { store: (k: string) => Record<string, unknown> } }).Alpine.store('settings').timerStyle = 'chess';
  });
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(page.locator('[data-pomo-timer="pomodoro"] svg circle[r="7.5"]')).toHaveCount(0);
  await expect(page.locator('[data-pomo-timer="pomodoro"] svg circle[r="58.5"], [data-pomo-timer="pomodoro"] svg circle[r="56"]')).toHaveCount(0);
  await expect(page.locator('[data-pomo-timer="pomodoro"] svg circle[r="3"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();

  const focusPlunger = page.locator('[data-pomo-timer="pomodoro"] [role="button"][aria-label="Switch to Break"]');
  await focusPlunger.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-pomo-timer="pomodoro"] [role="button"][aria-label="Switch to Focus"]')).toBeVisible();
});
