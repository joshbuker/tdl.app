import { DEFAULT_LIST_ICON, DEFAULT_TAG_ICON, listColor, type Validated } from '@tdl/domain';
import { describe, expect, test, vi } from 'vitest';
import { colorError, initialStyle, previewColor, saveStyle, styleChanges } from './list-style.ts';

const chosen = { id: 'house', color: '#26a69a', icon: 'home' };
const unchosen = { id: 'work', color: '', icon: '' };

describe('initialStyle', () => {
  test("the list's colour and icon as shown", () => {
    expect(initialStyle(chosen)).toEqual({ color: '#26a69a', icon: 'home' });
  });

  test('with none chosen, the assigned colour and the default icon', () => {
    expect(initialStyle(unchosen)).toEqual({ color: listColor(unchosen), icon: DEFAULT_LIST_ICON });
  });
});

describe('colorError', () => {
  test('hex codes are accepted, short or long, in either case', () => {
    for (const color of ['#abc', '#AABBCC', '#26a69a']) expect(colorError(color)).toBeNull();
  });

  test('anything else is rejected, because colours are hex codes', () => {
    for (const color of ['red', 'abc', '#abcd', '']) {
      expect(colorError(color)).toBe('listStyle.colorInvalid');
    }
  });
});

describe('previewColor', () => {
  test("the typed colour while it is a hex code, else the list's own", () => {
    expect(previewColor(chosen, { color: '#abc', icon: 'home' })).toBe('#abc');
    expect(previewColor(chosen, { color: '#ab', icon: 'home' })).toBe('#26a69a');
  });
});

describe('styleChanges', () => {
  test('only what differs from what is shown', () => {
    expect(styleChanges(chosen, { color: '#26a69a', icon: 'home' })).toEqual([]);
    expect(styleChanges(chosen, { color: '#ABC', icon: 'home' })).toEqual([
      { field: 'color', value: '#abc' },
    ]);
    expect(styleChanges(unchosen, { color: listColor(unchosen), icon: 'cart' })).toEqual([
      { field: 'icon', value: 'cart' },
    ]);
  });

  test('null while the colour is not a hex code', () => {
    expect(styleChanges(chosen, { color: 'red', icon: 'cart' })).toBeNull();
  });
});

describe('saveStyle', () => {
  const ok: Validated<void> = { ok: true, value: undefined };

  test('writes each change in turn', async () => {
    const write = vi.fn(() => Promise.resolve(ok));
    const changes = [
      { field: 'color', value: '#abc' },
      { field: 'icon', value: 'cart' },
    ] as const;
    expect(await saveStyle(changes, write)).toEqual(ok);
    expect(write.mock.calls).toEqual([
      ['color', '#abc'],
      ['icon', 'cart'],
    ]);
  });

  test('stops at the first refused change', async () => {
    const refused: Validated<void> = {
      ok: false,
      errors: [{ field: 'listId', code: 'forbidden' }],
    };
    const write = vi.fn(() => Promise.resolve(refused));
    const changes = [
      { field: 'color', value: '#abc' },
      { field: 'icon', value: 'cart' },
    ] as const;
    expect(await saveStyle(changes, write)).toEqual(refused);
    expect(write).toHaveBeenCalledTimes(1);
  });
});

describe("a tag's style", () => {
  test('starts from the tag icon when none is chosen, and choosing it changes nothing', () => {
    const style = initialStyle(unchosen, DEFAULT_TAG_ICON);
    expect(style.icon).toBe('tag');
    expect(styleChanges(unchosen, style, DEFAULT_TAG_ICON)).toEqual([]);
    expect(styleChanges(unchosen, { ...style, icon: DEFAULT_LIST_ICON }, DEFAULT_TAG_ICON)).toEqual(
      [{ field: 'icon', value: DEFAULT_LIST_ICON }],
    );
  });
});
