import { test, expect } from '@playwright/test';
import { openView } from './nav';

// On phones the block's done checkbox gets a 44px hit area that reaches past the 14px box.
// A tap in that extra area must only tick the block, not also start a move that opens the editor.
test.use({ viewport: { width: 390, height: 844 } });

test('tapping the enlarged hit area of a block checkbox ticks it without opening the editor', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 10, 20, 9));
  await page.addInitScript(() => {
    localStorage.setItem('todos', JSON.stringify([{
      id: 'task', todo: 'Review project brief', completed: false, isCluster: false, isPinned: false,
      parentId: null, createdAt: '2026-11-20T09:00:00.000Z', dueDate: null,
    }]));
    localStorage.setItem('scheduledItems', JSON.stringify([{
      id: 'block', taskId: 'task', date: '2026-11-20', startTimeMinutes: 600, endTimeMinutes: 660,
    }]));
  });
  await page.goto('/');
  await openView(page, 'schedule');

  const block = page.getByRole('button', { name: /^Review project brief, / });
  const checkbox = block.getByRole('checkbox');
  await checkbox.scrollIntoViewIfNeeded();
  const box = await checkbox.boundingBox();
  if (!box) throw new Error('checkbox has no box');

  // Just below the 14px box: inside the 44px hit area, outside the input itself
  await page.mouse.click(box.x + box.width / 2, box.y + box.height + 8);

  await expect(checkbox).toBeChecked();
  await expect(page.getByRole('dialog', { name: 'Edit block' })).toBeHidden();
});
