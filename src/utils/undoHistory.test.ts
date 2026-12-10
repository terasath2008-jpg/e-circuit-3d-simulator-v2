import test from 'node:test';
import assert from 'node:assert/strict';
import { getHistoryShortcut, HISTORY_LIMIT, pushBounded } from './undoHistory';

function key(k: string, mods: Partial<{ ctrl: boolean; meta: boolean; shift: boolean; alt: boolean }> = {}) {
  return {
    key: k,
    ctrlKey: Boolean(mods.ctrl),
    metaKey: Boolean(mods.meta),
    shiftKey: Boolean(mods.shift),
    altKey: Boolean(mods.alt),
  };
}

test('pushBounded keeps only the newest steps', () => {
  let stack: number[] = [];
  for (let i = 0; i < HISTORY_LIMIT + 10; i++) stack = pushBounded(stack, i);
  assert.equal(stack.length, HISTORY_LIMIT);
  assert.equal(stack[0], 10);
  assert.equal(stack[stack.length - 1], HISTORY_LIMIT + 9);
});

test('pushBounded does not change the stack it was given', () => {
  const before = [1, 2];
  const after = pushBounded(before, 3);
  assert.deepEqual(before, [1, 2]);
  assert.deepEqual(after, [1, 2, 3]);
});

test('Ctrl+Z undoes and Ctrl+Y or Ctrl+Shift+Z redoes', () => {
  assert.equal(getHistoryShortcut(key('z', { ctrl: true })), 'undo');
  assert.equal(getHistoryShortcut(key('Z', { ctrl: true, shift: true })), 'redo');
  assert.equal(getHistoryShortcut(key('y', { ctrl: true })), 'redo');
  assert.equal(getHistoryShortcut(key('z', { meta: true })), 'undo');
  assert.equal(getHistoryShortcut(key('Z', { meta: true, shift: true })), 'redo');
});

test('plain keys and other combinations are not history shortcuts', () => {
  assert.equal(getHistoryShortcut(key('z')), null);
  assert.equal(getHistoryShortcut(key('y')), null);
  assert.equal(getHistoryShortcut(key('z', { ctrl: true, alt: true })), null);
  assert.equal(getHistoryShortcut(key('y', { ctrl: true, shift: true })), null);
  assert.equal(getHistoryShortcut(key('x', { ctrl: true })), null);
});
