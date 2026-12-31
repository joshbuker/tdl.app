import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { watchPresses, type PressWatch } from './press.ts';

describe('watchPresses', () => {
  let page: EventTarget;
  let released: number;
  let presses: PressWatch;
  const send = (...types: string[]): void => {
    for (const type of types) page.dispatchEvent(new Event(type));
  };
  const point = (type: string, pointerType: string): void => {
    page.dispatchEvent(Object.assign(new Event(type), { pointerType }));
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

  test('a press by touch is held until its click, which comes later', () => {
    // As traced in the Android app, with the milliseconds before each.
    point('pointerdown', 'touch');
    vi.advanceTimersByTime(95);
    point('pointerup', 'touch');
    send('touchend');
    vi.advanceTimersByTime(16);
    expect([presses.held(), released]).toEqual([true, 0]);
    send('mousedown');
    vi.advanceTimersByTime(2);
    send('mouseup');
    vi.advanceTimersByTime(3);
    expect([presses.held(), released]).toEqual([true, 0]);
    send('click');
    expect([presses.held(), released]).toEqual([false, 1]);
    vi.runAllTimers();
    expect(released).toBe(1);
  });

  test('a press by touch that gets no click is over in half a second', () => {
    for (const later of [[], ['mousedown', 'mouseup']]) {
      released = 0;
      point('pointerdown', 'touch');
      point('pointerup', 'touch');
      send(...later);
      vi.advanceTimersByTime(499);
      expect([presses.held(), released]).toEqual([true, 0]);
      vi.advanceTimersByTime(1);
      expect([presses.held(), released]).toEqual([false, 1]);
    }
  });

  test('a touch that turns into a scroll, or a long press with its menu, is over at once', () => {
    for (const end of ['pointercancel', 'contextmenu']) {
      released = 0;
      point('pointerdown', 'touch');
      vi.advanceTimersByTime(700);
      expect(presses.held()).toBe(true);
      point(end, 'touch');
      vi.advanceTimersByTime(0);
      expect([end, presses.held(), released]).toEqual([end, false, 1]);
      // The finger is let go later.
      point('pointerup', 'touch');
      vi.runAllTimers();
      expect(released).toBe(1);
    }
  });

  test('a second tap before the first one’s click goes on until its own', () => {
    point('pointerdown', 'touch');
    point('pointerup', 'touch');
    vi.advanceTimersByTime(400);
    point('pointerdown', 'touch');
    vi.advanceTimersByTime(400);
    expect([presses.held(), released]).toEqual([true, 0]);
    point('pointerup', 'touch');
    send('mousedown', 'mouseup', 'click');
    expect([presses.held(), released]).toEqual([false, 1]);
  });

  test('a mouse or a pen used after a finger is over just after it’s let go, as ever', () => {
    for (const type of ['mouse', 'pen']) {
      point('pointerdown', 'touch');
      point('pointerup', 'touch');
      send('mousedown', 'mouseup', 'click');
      released = 0;
      point('pointerdown', type);
      send('mousedown');
      point('pointerup', type);
      send('mouseup');
      vi.advanceTimersByTime(0);
      expect([type, presses.held(), released]).toEqual([type, false, 1]);
    }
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

  test('what must wait for the press runs once it’s over, or at once without one', () => {
    const ran: string[] = [];
    presses.afterPress(() => ran.push('none held'));
    expect(ran).toEqual(['none held']);

    point('pointerdown', 'touch');
    presses.afterPress(() => ran.push(`released ${released}`));
    point('pointerup', 'touch');
    expect(ran).toHaveLength(1);
    send('mousedown', 'mouseup', 'click');
    expect(ran).toEqual(['none held', 'released 1']);
    // Once only.
    send('mousedown', 'click');
    expect(ran).toHaveLength(2);
  });

  test('stopped, it hears nothing more', () => {
    presses.afterPress(() => undefined);
    send('pointerdown', 'pointerup');
    presses.stop();
    vi.runAllTimers();
    send('pointerdown', 'click');
    expect([presses.held(), released]).toEqual([false, 0]);
  });
});
