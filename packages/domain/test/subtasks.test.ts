import { generateKeyBetween } from 'fractional-indexing';
import { describe, expect, test } from 'vitest';
import { MAX_TITLE_LENGTH } from '../src/validation.ts';
import { validateField } from '../src/fields.ts';
import { orderSubtasks, positionAtEnd, positionsForMove, subtaskProgress } from '../src/subtasks.ts';

const sub = (id: string, position: string) => ({ id, position });

describe('orderSubtasks', () => {
  test('sorts by position', () => {
    expect(orderSubtasks([sub('a', 'a1'), sub('b', 'a0')]).map((s) => s.id)).toEqual(['b', 'a']);
  });

  test('breaks equal keys by id, the same on every device', () => {
    expect(orderSubtasks([sub('b', 'a1'), sub('a', 'a1')]).map((s) => s.id)).toEqual(['a', 'b']);
    expect(orderSubtasks([sub('a', 'a1'), sub('b', 'a1')]).map((s) => s.id)).toEqual(['a', 'b']);
  });

  test('does not mutate its input', () => {
    const input = [sub('a', 'a1'), sub('b', 'a0')];
    orderSubtasks(input);
    expect(input.map((s) => s.id)).toEqual(['a', 'b']);
  });
});

describe('positionAtEnd', () => {
  test('returns a key for an empty list', () => {
    expect(typeof positionAtEnd([])).toBe('string');
  });

  test('sorts after every existing key', () => {
    const end = positionAtEnd([{ position: 'a0' }, { position: 'a1' }]);
    expect(end > 'a1').toBe(true);
  });

  test('is after the largest key even when the list is unordered', () => {
    expect(positionAtEnd([{ position: 'a1' }, { position: 'a0' }]) > 'a1').toBe(true);
  });
});

describe('positionsForMove', () => {
  const three = [sub('a', 'a0'), sub('b', 'a1'), sub('c', 'a2')];

  test('moving the last to the front writes one key before the first', () => {
    const changes = positionsForMove(three, 'c', 0);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.id).toBe('c');
    expect((changes[0]?.position ?? '') < 'a0').toBe(true);
  });

  test('moving the first to the end writes one key after the last', () => {
    const changes = positionsForMove(three, 'a', 2);
    expect(changes).toHaveLength(1);
    expect((changes[0]?.position ?? '') > 'a2').toBe(true);
  });

  test('moving between two neighbours writes a key between them', () => {
    const changes = positionsForMove(three, 'a', 1);
    expect(changes).toHaveLength(1);
    const key = changes[0]?.position ?? '';
    expect(key > 'a1' && key < 'a2').toBe(true);
  });

  test('a move to the same place is a no-op', () => {
    expect(positionsForMove(three, 'a', 0)).toEqual([]);
    expect(positionsForMove(three, 'b', 1)).toEqual([]);
  });

  test('moving up from index 0 (to -1) is a no-op, and so is moving down past the end', () => {
    expect(positionsForMove(three, 'a', -1)).toEqual([]);
    expect(positionsForMove(three, 'c', 3)).toEqual([]);
  });

  test('an unknown id is a no-op', () => {
    expect(positionsForMove(three, 'zzz', 0)).toEqual([]);
  });

  test('equal neighbours: re-keys one first, then the move lands between them (two devices added at once)', () => {
    // 'x' and 'y' were added at the same place on two devices; the id tie-break orders x before y.
    const ordered = orderSubtasks([sub('x', 'a1'), sub('y', 'a1'), sub('m', 'a0')]); // m, x, y
    const changes = positionsForMove(ordered, 'm', 1); // between x and y
    expect(changes).toHaveLength(2);
    const [rekey, move] = changes as [{ id: string; position: string }, { id: string; position: string }];
    expect(['x', 'y']).toContain(rekey.id);
    expect(move.id).toBe('m');
    // Apply both changes and check the resulting order: m sits between x and y.
    const after = ordered.map((s) => {
      const c = changes.find((ch) => ch.id === s.id);
      return c === undefined ? s : { ...s, position: c.position };
    });
    expect(orderSubtasks(after).map((s) => s.id)).toEqual(['x', 'm', 'y']);
  });

  test('applying the changes in order never makes the library throw', () => {
    const ordered = orderSubtasks([sub('x', 'a1'), sub('y', 'a1'), sub('z', 'a1'), sub('m', 'a0')]); // m, x, y, z
    const changes = positionsForMove(ordered, 'm', 2); // between y and z
    const after = ordered.map((s) => {
      const c = changes.find((ch) => ch.id === s.id);
      return c === undefined ? s : { ...s, position: c.position };
    });
    expect(orderSubtasks(after).map((s) => s.id)).toEqual(['x', 'y', 'm', 'z']);
  });

  test('the library throws on equal keys, which is why the wrapper re-keys first', () => {
    expect(() => generateKeyBetween('a1', 'a1')).toThrow(/>=/);
  });
});

describe('subtaskProgress', () => {
  test('is null when there are no subtasks', () => {
    expect(subtaskProgress([])).toBeNull();
  });

  test('counts checked subtasks', () => {
    expect(subtaskProgress([{ checked: true }, { checked: false }, { checked: false }])).toEqual({ done: 1, total: 3 });
  });
});

describe('validateField for subtasks', () => {
  test('a blank title is required', () => {
    expect(validateField('subtask', 'title', '  ')).toEqual({ ok: false, errors: [{ field: 'title', code: 'required' }] });
  });

  test('a title over the task title limit is too long', () => {
    expect(validateField('subtask', 'title', 'x'.repeat(MAX_TITLE_LENGTH + 1))).toEqual({
      ok: false,
      errors: [{ field: 'title', code: 'too-long' }],
    });
    expect(validateField('subtask', 'title', 'x'.repeat(MAX_TITLE_LENGTH)).ok).toBe(true);
  });

  test('a title is trimmed', () => {
    expect(validateField('subtask', 'title', '  Charger ')).toEqual({ ok: true, value: 'Charger' });
  });

  test('a position is a key the library accepts', () => {
    expect(validateField('subtask', 'position', 'a0')).toEqual({ ok: true, value: 'a0' });
    expect(validateField('subtask', 'position', generateKeyBetween('a0', 'a1'))).toMatchObject({ ok: true });
  });

  test.each(['', 'a', '!!', 'a0 ', 5, null])('rejects the malformed position %j', (value) => {
    expect(validateField('subtask', 'position', value)).toEqual({ ok: false, errors: [{ field: 'position', code: 'invalid' }] });
  });

  test('checked is a boolean', () => {
    expect(validateField('subtask', 'checked', true)).toEqual({ ok: true, value: true });
    expect(validateField('subtask', 'checked', 'yes')).toEqual({ ok: false, errors: [{ field: 'checked', code: 'invalid' }] });
  });
});
