import { beforeEach, expect, test } from "vitest";
import { exportBackup, importBackup } from '../src/lib/storage';

beforeEach(() => {
  const data = new Map<string, string>();
  globalThis.localStorage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key),
  } as unknown as Storage;
});

test('replacing an exported backup removes app keys absent from the backup', () => {
  localStorage.setItem('todos', '[{"id":"saved"}]');
  const backup = exportBackup();
  localStorage.setItem('goals', '[{"id":"new"}]');
  localStorage.setItem('theme', 'dark');
  localStorage.setItem('unrelated', 'keep');

  expect(importBackup(backup)).toEqual({ ok: true, count: 1 });
  expect(localStorage.getItem('goals')).toBe(null);
  expect(localStorage.getItem('theme')).toBe(null);
  expect(JSON.parse(localStorage.getItem('todos')!)).toEqual([
    { id: 'saved', todo: '', parentId: null, estimateMinutes: null }
  ]);
  expect(localStorage.getItem('unrelated')).toBe('keep');
});

test('an exported backup carries disclosure preferences', () => {
  localStorage.setItem('insightsDetails', 'open');
  localStorage.setItem('settingsMore', 'closed');
  const backup = exportBackup();
  localStorage.setItem('insightsDetails', 'closed');
  localStorage.removeItem('settingsMore');

  expect(importBackup(backup).ok).toBe(true);
  expect(localStorage.getItem('insightsDetails')).toBe('open');
  expect(localStorage.getItem('settingsMore')).toBe('closed');
});

test('an empty backup is rejected and leaves existing data untouched', () => {
  const backup = exportBackup();
  localStorage.setItem('goals', '[]');
  localStorage.setItem('unrelated', 'keep');
  expect(importBackup(backup)).toEqual({
    ok: false,
    error: 'This backup does not contain any Zen Frame data to restore.'
  });
  expect(importBackup(JSON.stringify({ app: 'zen-frame', version: 1, data: { unknown: [] } })).ok).toBe(false);
  expect(localStorage.getItem('goals')).toBe('[]');
  expect(localStorage.getItem('unrelated')).toBe('keep');
});

test('exported backups omit null scheduled entries ignored at load', () => {
  const valid = { id: 'b1', taskId: 't1', date: '2026-03-02', startTimeMinutes: 540, endTimeMinutes: 600 };
  localStorage.setItem('scheduledItems', JSON.stringify([null, valid]));

  const backup = exportBackup();

  expect(importBackup(backup)).toEqual({ ok: true, count: 1 });
  expect(JSON.parse(localStorage.getItem('scheduledItems')!)).toEqual([valid]);
});

test('invalid backups leave existing data untouched', () => {
  localStorage.setItem('goals', '[]');
  for (const raw of ['{', '{}', JSON.stringify({ app: 'zen-frame', version: 2, data: {} }),
    JSON.stringify({ app: 'zen-frame', version: 1, data: { todos: [], goals: 'invalid' } })]) {
    expect(importBackup(raw).ok).toBe(false);
    expect(localStorage.getItem('goals')).toBe('[]');
  }
});

test('non-array todos and focus sessions are rejected before normalization', () => {
  localStorage.setItem('todos', '[{"id":"existing"}]');
  for (const key of ['todos', 'pomoSessions']) {
    for (const value of [{}, 'x', null, 1]) {
      expect(importBackup(JSON.stringify({ app: 'zen-frame', version: 1,
        data: { [key]: value } }))).toEqual({
        ok: false, error: `Invalid "${key}" data in backup.`
      });
      expect(localStorage.getItem('todos')).toBe('[{"id":"existing"}]');
    }
  }
});

test('a failed write rolls back overwritten and removed keys', () => {
  localStorage.setItem('todos', '["original"]');
  localStorage.setItem('goals', '["new"]');
  const setItem = localStorage.setItem;
  localStorage.setItem = (key, value) => {
    if (key === 'settings') throw new Error('Storage full');
    return setItem(key, value);
  };
  const result = importBackup(JSON.stringify({ app: 'zen-frame', version: 1,
    data: { todos: [], settings: {} } }));
  expect(result.ok).toBe(false);
  expect(localStorage.getItem('todos')).toBe('["original"]');
  expect(localStorage.getItem('goals')).toBe('["new"]');
  expect(localStorage.getItem('settings')).toBe(null);
});

test('a failed removal rolls back keys already removed', () => {
  localStorage.setItem('todos', '[]');
  localStorage.setItem('goals', '[]');
  const removeItem = localStorage.removeItem;
  localStorage.removeItem = key => {
    if (key === 'goals') throw new Error('Storage unavailable');
    return removeItem(key);
  };
  expect(importBackup(JSON.stringify({ app: 'zen-frame', version: 1, data: { theme: 'dark' } })).ok).toBe(false);
  expect(localStorage.getItem('todos')).toBe('[]');
  expect(localStorage.getItem('goals')).toBe('[]');
});

test('rollback frees imported values before restoring removed keys under quota', () => {
  const data = new Map<string, string>();
  localStorage.getItem = key => data.get(key) ?? null;
  localStorage.removeItem = key => { data.delete(key); };
  localStorage.setItem = (key, value) => {
    const size = [...data.entries()].reduce((total, [storedKey, storedValue]) =>
      total + (storedKey === key ? 0 : storedValue.length), value.length);
    if (size > 100) throw new Error('Quota exceeded');
    data.set(key, value);
  };
  localStorage.setItem('todos', '["original"]');
  localStorage.setItem('settings', '{}');
  localStorage.setItem('unrelated', 'keep');
  const previous = new Map(data);

  const result = importBackup(JSON.stringify({ app: 'zen-frame', version: 1,
    data: { settings: { name: 'x'.repeat(80) }, theme: 'y'.repeat(20) } }));

  expect(result.ok).toBe(false);
  expect(data).toEqual(previous);
});
