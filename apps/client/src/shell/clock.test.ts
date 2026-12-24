import { describe, expect, test } from 'vitest';
import { createMinuteClock } from './clock.ts';

function setup(start: string, zone = 'UTC') {
  let nowInstant = Temporal.Instant.from(start);
  let currentZone = zone;
  let timer: { fn: () => void; ms: number } | null = null;
  let sets = 0;
  const visible = new Set<() => void>();
  let changes = 0;
  const clock = createMinuteClock({
    zone: () => currentZone,
    now: () => nowInstant,
    timers: {
      set: (fn, ms) => {
        sets += 1;
        timer = { fn, ms };
        return timer;
      },
      clear: (handle) => {
        if (timer === handle) timer = null;
      },
    },
    onVisible: (listener) => {
      visible.add(listener);
      return () => visible.delete(listener);
    },
    changed: () => {
      changes += 1;
    },
  });
  return {
    clock,
    advance: (to: string) => {
      nowInstant = Temporal.Instant.from(to);
    },
    setZone: (z: string) => {
      currentZone = z;
    },
    fire: () => timer?.fn(),
    timer: () => timer,
    sets: () => sets,
    show: () => visible.forEach((listener) => listener()),
    listeners: () => visible.size,
    changes: () => changes,
  };
}

describe('createMinuteClock', () => {
  test('it waits for the next minute boundary, then moves on', () => {
    const t = setup('2026-11-16T10:00:20Z');
    expect(t.clock.now().toString()).toBe('2026-11-16T10:00:00Z');
    expect(t.timer()?.ms).toBe(40_000);
    t.advance('2026-11-16T10:01:00.010Z');
    t.fire();
    expect(t.clock.now().toString()).toBe('2026-11-16T10:01:00Z');
    expect(t.changes()).toBe(1);
    expect(t.timer()?.ms).toBe(59_990);
  });

  test('a tick within the same minute changes nothing', () => {
    const t = setup('2026-11-16T10:00:20Z');
    t.advance('2026-11-16T10:00:59.999Z');
    t.fire();
    expect(t.changes()).toBe(0);
  });

  test('after a long sleep, becoming visible shows the new day at once', () => {
    const t = setup('2026-11-16T23:50:00Z');
    expect(t.clock.today().toString()).toBe('2026-11-16');
    t.advance('2026-11-18T07:00:00Z');
    t.show();
    expect(t.clock.today().toString()).toBe('2026-11-18');
    expect(t.changes()).toBe(1);
  });

  test("when the account's zone changes, today follows at once", () => {
    const t = setup('2026-11-16T20:00:00Z');
    expect(t.clock.today().toString()).toBe('2026-11-16');
    t.setZone('Asia/Tokyo');
    expect(t.clock.today().toString()).toBe('2026-11-17');
  });

  test('stop clears the timer and the visibility listener', () => {
    const t = setup('2026-11-16T10:00:20Z');
    expect(t.listeners()).toBe(1);
    t.clock.stop();
    expect(t.timer()).toBeNull();
    expect(t.listeners()).toBe(0);
  });
});
