import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { watchPresses, type PressWatch } from './press.ts';

describe('watchPresses', () => {
  let page: EventTarget;
  let released: number;
  let presses: PressWatch;
  const send = (...types: string[]): void => {
    for (const type of types) page.dispatchEvent(new Event(type));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    page = new EventTarget();
    released = 0;
    presses = watchPresses(page, () => released++);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test('a press is held until its click, and said to be over before what was clicked hears it', () => {
    expect(presses.held()).toBe(false);
    send('pointerdown', 'mousedown');
    vi.advanceTimersByTime(1000);
    expect(presses.held()).toBe(true);
    send('pointerup', 'mouseup');
    expect([presses.held(), released]).toEqual([true, 0]);
    send('click');
    expect([presses.held(), released]).toEqual([false, 1]);
    vi.runAllTimers();
    expect(released).toBe(1);
  });

  test('one that ends without a click is over just after', () => {
    for (const end of [['pointerup', 'mouseup'], ['pointercancel']]) {
      released = 0;
      send('pointerdown', 'mousedown', ...end);
      expect([presses.held(), released]).toEqual([true, 0]);
      vi.runAllTimers();
      expect([presses.held(), released]).toEqual([false, 1]);
    }
  });

  test('a tap’s mouse events, which can come later, are a press of their own', () => {
    send('pointerdown', 'pointerup');
    vi.runAllTimers();
    expect([presses.held(), released]).toEqual([false, 1]);
    send('mousedown');
    expect(presses.held()).toBe(true);
    send('mouseup', 'click');
    expect([presses.held(), released]).toEqual([false, 2]);

    // Or at once, before the first is over.
    send('pointerdown', 'pointerup', 'mousedown');
    vi.runAllTimers();
    expect([presses.held(), released]).toEqual([true, 2]);
  });

  test('a menu opened by the press, a key, or the window left behind ends it at once', () => {
    // The finger or the button can then be let go where the page never hears of it.
    for (const end of ['contextmenu', 'keydown', 'blur']) {
      released = 0;
      send('pointerdown', 'mousedown', end);
      expect([end, presses.held(), released]).toEqual([end, false, 1]);
      vi.runAllTimers();
      expect(released).toBe(1);
    }
  });

  test('focus moving from one thing on the page to another doesn’t end it', () => {
    send('pointerdown', 'mousedown');
    const blur = new Event('blur');
    // As the window hears the blur of what had focus.
    Object.defineProperty(blur, 'target', { value: new EventTarget() });
    page.dispatchEvent(blur);
    expect([presses.held(), released]).toEqual([true, 0]);
  });

  test('a click from the keyboard is no press', () => {
    send('click');
    expect(released).toBe(0);
  });

  test('stopped, it hears nothing more', () => {
    send('pointerdown', 'pointerup');
    presses.stop();
    vi.runAllTimers();
    send('pointerdown', 'click');
    expect([presses.held(), released]).toEqual([false, 0]);
  });
});
