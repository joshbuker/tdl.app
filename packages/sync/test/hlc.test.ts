import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { compareHlc, createClock, deviceOf } from '../src/hlc.ts';

describe('createClock', () => {
  test('ticks with a frozen clock are strictly increasing', () => {
    const clock = createClock('node-a', () => 1_000);
    let previous = clock.tick();
    for (let i = 0; i < 1000; i++) {
      const next = clock.tick();
      expect(next > previous).toBe(true);
      previous = next;
    }
  });

  test('formats as padded ms, counter and node id', () => {
    const clock = createClock('node-a', () => 42);
    expect(clock.tick()).toBe('000000000000042:000000:node-a');
    expect(clock.tick()).toBe('000000000000042:000001:node-a');
  });

  test('the next tick after receiving a remote value 10 s ahead is greater than it', () => {
    const clock = createClock('node-a', () => 1_000);
    const remote = createClock('node-b', () => 11_000).tick();
    clock.receive(remote);
    expect(clock.tick() > remote).toBe(true);
  });

  test('ticks still increase when the wall clock goes backwards', () => {
    const times = [5_000, 4_000, 3_000, 3_000, 9_000, 1_000];
    let i = 0;
    const clock = createClock('node-a', () => times[i++] ?? 0);
    let previous = clock.tick();
    for (let n = 1; n < times.length; n++) {
      const next = clock.tick();
      expect(next > previous).toBe(true);
      previous = next;
    }
  });

  test('at the same instant the node id breaks ties', () => {
    const a = createClock('node-a', () => 1_000).tick();
    const b = createClock('node-b', () => 1_000).tick();
    expect(a < b).toBe(true);
    expect(compareHlc(a, b)).toBe(-1);
    expect(compareHlc(b, a)).toBe(1);
    expect(compareHlc(a, a)).toBe(0);
  });

  test('outputs are strictly increasing for any interleaving of tick and receive', () => {
    const step = fc.oneof(
      fc.record({ kind: fc.constant('tick' as const), wall: fc.integer({ min: 0, max: 100_000 }) }),
      fc.record({
        kind: fc.constant('receive' as const),
        wall: fc.integer({ min: 0, max: 100_000 }),
        remoteMs: fc.integer({ min: 0, max: 200_000 }),
        remoteCounter: fc.integer({ min: 0, max: 50 }),
      }),
    );
    fc.assert(
      fc.property(fc.array(step, { maxLength: 100 }), (steps) => {
        let wall = 0;
        const clock = createClock('node-a', () => wall);
        let previous = '';
        for (const s of steps) {
          wall = s.wall;
          if (s.kind === 'receive') {
            const remote = `${String(s.remoteMs).padStart(15, '0')}:${String(s.remoteCounter).padStart(6, '0')}:node-b`;
            clock.receive(remote);
            previous = previous > remote ? previous : remote;
          } else {
            const next = clock.tick();
            expect(next > previous).toBe(true);
            previous = next;
          }
        }
      }),
    );
  });

  test('receive throws on malformed or out-of-range remotes', () => {
    const clock = createClock('node-a', () => 1_000);
    for (const bad of ['z', '9', '', '9999999999999999:000000:b', '000000000000001:1000000:b', '-00000000000001:000000:b', '000000000000001::b']) {
      expect(() => {
        clock.receive(bad);
      }).toThrow();
    }
  });

  test('tick advances the millisecond when the counter would exceed 999999', () => {
    const clock = createClock('node-a', () => 1_000);
    clock.receive('000000000001000:999999:node-b');
    const next = clock.tick();
    expect(next).toBe('000000000001001:000000:node-a');
  });
});

test('deviceOf gives the node ID, colons in it included', () => {
  expect(deviceOf(createClock('0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b', () => 42).tick())).toBe('0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b');
  expect(deviceOf(createClock('a:b', () => 42).tick())).toBe('a:b');
});
