import { describe, expect, test } from 'vitest';
import { backAction, layerOf, topLayer } from './back-button.ts';

describe('layerOf', () => {
  test('the dialogs in the address name themselves', () => {
    expect(layerOf('task')).toBe('task');
    expect(layerOf('create')).toBe('create');
    expect(layerOf('search')).toBe('search');
  });

  test('any other dialog or menu is another layer', () => {
    expect(layerOf(null)).toBe('other');
    expect(layerOf('')).toBe('other');
    expect(layerOf('share')).toBe('other');
  });
});

describe('topLayer', () => {
  test('none when nothing is open', () => {
    expect(topLayer([])).toBeNull();
  });

  test('the last one opened', () => {
    expect(
      topLayer([
        { layer: 'task', leaving: false },
        { layer: 'other', leaving: false },
      ]),
    ).toBe('other');
  });

  test('skips one that is already closing', () => {
    expect(
      topLayer([
        { layer: 'task', leaving: false },
        { layer: 'other', leaving: true },
      ]),
    ).toBe('task');
    expect(topLayer([{ layer: 'search', leaving: true }])).toBeNull();
  });
});

describe('backAction', () => {
  test('a dialog or menu over task detail closes on its own', () => {
    expect(backAction('other', { depth: 2, overPage: true }, true)).toBe('close-top');
  });

  test('task detail goes back one task once the user has moved to a linked task', () => {
    expect(backAction('task', { depth: 1, overPage: true }, true)).toBe('back-in-dialog');
    expect(backAction('task', { depth: 3, overPage: false }, true)).toBe('back-in-dialog');
  });

  test('task detail closes from the task that first opened it', () => {
    expect(backAction('task', { depth: 0, overPage: true }, true)).toBe('close-top');
  });

  test('task detail that came with the address closes', () => {
    expect(backAction('task', null, false)).toBe('close-top');
  });

  test('the create dialog and search close', () => {
    expect(backAction('create', null, true)).toBe('close-top');
    expect(backAction('search', { depth: 0, overPage: true }, true)).toBe('close-top');
  });

  test('with no dialog open, back through the history', () => {
    expect(backAction(null, null, true)).toBe('history-back');
  });

  test('with no dialog open and nothing to go back to, leave the app', () => {
    expect(backAction(null, null, false)).toBe('leave-app');
  });
});
