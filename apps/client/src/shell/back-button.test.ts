import { describe, expect, test } from 'vitest';
import { backAction, layerOf, openLayersOf, topLayer, type LayerElement } from './back-button.ts';

describe('layerOf', () => {
  test('the dialogs in the address name themselves', () => {
    expect(layerOf('task')).toBe('task');
    expect(layerOf('create')).toBe('create');
    expect(layerOf('search')).toBe('search');
  });

  test('so does the menu of names in a title', () => {
    expect(layerOf('name-menu')).toBe('name-menu');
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

// What the page shows: a dialog's content inside its root, or a menu or tooltip.
const taskDialog = { backLayer: 'task', className: 'q-dialog fullscreen q-dialog--modal' };
const inDialog = (
  dialog: LayerElement['dialog'],
  className = 'q-dialog__inner flex',
): LayerElement => ({ className, backLayer: null, dialog });

describe('openLayersOf', () => {
  test('a dialog in the address is its own layer', () => {
    expect(openLayersOf([inDialog(taskDialog)])).toEqual([{ layer: 'task', leaving: false }]);
  });

  test('a dialog without a backdrop is skipped, since Escape does not reach it', () => {
    const sessionEnded = { backLayer: null, className: 'q-dialog fullscreen q-dialog--seamless' };
    expect(openLayersOf([inDialog(taskDialog), inDialog(sessionEnded)])).toEqual([
      { layer: 'task', leaving: false },
    ]);
  });

  test('a menu nested in task detail is another layer', () => {
    expect(
      openLayersOf([inDialog(taskDialog), inDialog(taskDialog, 'q-menu q-position-engine')]),
    ).toEqual([
      { layer: 'task', leaving: false },
      { layer: 'other', leaving: false },
    ]);
  });

  test('a dialog nested in task detail is another layer', () => {
    const share = { backLayer: null, className: 'q-dialog fullscreen q-dialog--modal' };
    expect(openLayersOf([inDialog(taskDialog), inDialog(share)])[1]).toEqual({
      layer: 'other',
      leaving: false,
    });
  });

  test('the menu of names in a title is its own layer, over the dialog it is in', () => {
    const create = { backLayer: 'create', className: 'q-dialog fullscreen q-dialog--modal' };
    const menu = { className: 'name-menu', backLayer: 'name-menu', dialog: create };
    const open = openLayersOf([inDialog(create), menu]);
    expect(open).toEqual([
      { layer: 'create', leaving: false },
      { layer: 'name-menu', leaving: false },
    ]);
    expect(topLayer(open)).toBe('name-menu');
    // A picker opened over both is on top.
    const picker = { backLayer: null, className: 'q-dialog fullscreen q-dialog--modal' };
    expect(topLayer(openLayersOf([inDialog(create), menu, inDialog(picker)]))).toBe('other');
  });

  test('a shown tooltip is another layer', () => {
    expect(
      openLayersOf([{ className: 'q-tooltip q-tooltip--style', backLayer: null, dialog: null }]),
    ).toEqual([{ layer: 'other', leaving: false }]);
  });

  test('one that has started to close is marked as leaving', () => {
    expect(
      openLayersOf([
        inDialog(taskDialog, 'q-dialog__inner q-transition--fade-leave-active'),
        { className: 'q-menu q-transition--fade-leave-to', backLayer: null, dialog: null },
      ]),
    ).toEqual([
      { layer: 'task', leaving: true },
      { layer: 'other', leaving: true },
    ]);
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

  test('the menu of names closes first, on its own, in the create dialog and in task detail', () => {
    expect(backAction('name-menu', null, true)).toBe('close-name-menu');
    expect(backAction('name-menu', { depth: 2, overPage: true }, true)).toBe('close-name-menu');
  });

  test('with no dialog open, back through the history', () => {
    expect(backAction(null, null, true)).toBe('history-back');
  });

  test('with no dialog open and nothing to go back to, leave the app', () => {
    expect(backAction(null, null, false)).toBe('leave-app');
  });
});
