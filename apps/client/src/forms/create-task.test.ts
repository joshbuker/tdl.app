import type { Validated } from '@tdl/domain';
import { describe, expect, test, vi } from 'vitest';
import { CreateEntry } from './create-task.ts';

type Created = { title: string; notes: string };

/** A create that records what it was asked for, finishing when `finish` is called. */
function controlled(): {
  calls: Created[];
  finish: (result?: Validated<unknown>) => void;
  create: (title: string, notes: string) => Promise<Validated<unknown>>;
} {
  const calls: Created[] = [];
  const waiting: ((result: Validated<unknown>) => void)[] = [];
  return {
    calls,
    finish: (result = { ok: true, value: undefined }) => waiting.shift()?.(result),
    create: (title, notes) => {
      calls.push({ title, notes });
      return new Promise((resolve) => waiting.push(resolve));
    },
  };
}

const ok = (): Promise<Validated<unknown>> => Promise.resolve({ ok: true, value: undefined });

describe('CreateEntry', () => {
  test('adds the title and notes, then clears them for the next task', async () => {
    const created: Created[] = [];
    const entry = new CreateEntry((title, notes) => {
      created.push({ title, notes });
      return ok();
    });
    entry.title = 'Buy milk';
    entry.notes = 'Semi-skimmed';

    expect(await entry.submit()).toBe('created');
    expect(created).toEqual([{ title: 'Buy milk', notes: 'Semi-skimmed' }]);
    expect(entry).toMatchObject({ title: '', notes: '', error: null });
  });

  test('a blank title adds nothing and says a title is required', async () => {
    const created: Created[] = [];
    const entry = new CreateEntry((title, notes) => {
      created.push({ title, notes });
      return ok();
    });
    entry.title = '   ';
    entry.notes = 'Something';

    expect(await entry.submit()).toBe('invalid');
    expect(created).toEqual([]);
    expect(entry).toMatchObject({ title: '   ', notes: 'Something', error: 'errors.required' });
  });

  test('a title over 500 characters adds nothing and says it is too long', async () => {
    const entry = new CreateEntry(ok);
    entry.title = 'a'.repeat(501);

    expect(await entry.submit()).toBe('invalid');
    expect(entry.error).toBe('errors.too-long');
  });

  test('a title is one line: line breaks typed or pasted become spaces', () => {
    const entry = new CreateEntry(ok);

    entry.type('Buy\nmilk\r\nand eggs');

    expect(entry.title).toBe('Buy milk and eggs');
  });

  test('what submit is given goes to create, as it was then', async () => {
    const lists: string[] = [];
    const entry = new CreateEntry<string>((_title, _notes, listId) => {
      lists.push(listId);
      return ok();
    });
    entry.title = 'Buy milk';

    await entry.submit('groceries');

    expect(lists).toEqual(['groceries']);
  });

  test('typing clears the error', async () => {
    const entry = new CreateEntry(ok);
    await entry.submit();
    expect(entry.error).toBe('errors.required');

    entry.type('B');

    expect(entry).toMatchObject({ title: 'B', error: null });
  });

  test('titles added quickly are created one after another, in order', async () => {
    const pending = controlled();
    const entry = new CreateEntry(pending.create);

    entry.title = 'Buy milk';
    const first = entry.submit();
    entry.title = 'Buy eggs';
    const second = entry.submit();
    // The box is ready for the next title at once.
    expect(entry.title).toBe('');
    await Promise.resolve();
    expect(pending.calls.map((call) => call.title)).toEqual(['Buy milk']);

    pending.finish();
    expect(await first).toBe('created');
    await Promise.resolve();
    expect(pending.calls.map((call) => call.title)).toEqual(['Buy milk', 'Buy eggs']);
    pending.finish();
    expect(await second).toBe('created');
  });

  test('a refused create puts the title back, unless something new was typed', async () => {
    const refused: Validated<unknown> = {
      ok: false,
      errors: [{ field: 'listId', code: 'forbidden' }],
    };
    const entry = new CreateEntry(() => Promise.resolve(refused));
    entry.title = 'Buy milk';
    entry.notes = 'Semi-skimmed';

    expect(await entry.submit()).toBe('failed');
    expect(entry).toMatchObject({
      title: 'Buy milk',
      notes: 'Semi-skimmed',
      error: 'errors.forbidden',
    });

    const pending = controlled();
    const typedOn = new CreateEntry(pending.create);
    typedOn.title = 'Buy milk';
    const result = typedOn.submit();
    typedOn.type('Buy eggs');
    await Promise.resolve();
    pending.finish(refused);

    expect(await result).toBe('failed');
    expect(typedOn).toMatchObject({ title: 'Buy eggs', error: 'errors.forbidden' });
  });

  test('a create that throws is reported like a refusal', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const entry = new CreateEntry(() => Promise.reject(new Error('disk full')));
    entry.title = 'Buy milk';

    expect(await entry.submit()).toBe('failed');
    expect(entry).toMatchObject({ title: 'Buy milk', error: 'errors.unknown' });
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  test('reset empties the box and its error', async () => {
    const entry = new CreateEntry(ok);
    await entry.submit();
    entry.title = 'Buy';
    entry.notes = 'x';

    entry.reset();

    expect(entry).toMatchObject({ title: '', notes: '', error: null });
  });
});
