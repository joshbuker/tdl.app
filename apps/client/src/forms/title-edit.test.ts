import type { Id, Validated } from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import { TitleEdit } from './title-edit.ts';

const ok: Validated<void> = { ok: true, value: undefined };

/** For the tests that don't look at what a save replaces. */
const unset = (): null => null;

/** A save that records each title and resolves when told to. */
function recorder(): {
  saves: string[];
  save: (title: string) => Promise<Validated<void>>;
  finish: () => void;
} {
  const saves: string[] = [];
  let resolvers: (() => void)[] = [];
  return {
    saves,
    save: (title) => {
      saves.push(title);
      return new Promise((resolve) => {
        resolvers.push(() => {
          resolve(ok);
        });
      });
    },
    finish: () => {
      for (const resolve of resolvers) resolve();
      resolvers = [];
    },
  };
}

describe('TitleEdit', () => {
  test('typing from before the field turned read-only is still saved on leaving it', async () => {
    // The task was trashed on another device while its title was being typed (Review Focus 4).
    const edit = new TitleEdit('Paint fence', unset);
    const saves: string[] = [];
    const refuse = (title: string): Promise<Validated<void>> => {
      saves.push(title);
      return Promise.resolve({ ok: false, errors: [{ field: 'taskId', code: 'invalid' }] });
    };
    edit.type('Stain fence');
    await edit.blur(refuse);
    expect(saves).toEqual(['Stain fence']);
    // Not lost silently: the typing stays, with the refusal.
    expect(edit.typed).toBe('Stain fence');
    expect(edit.error).toBe('errors.invalid');
  });

  test('committing a title already being saved waits for that save, and fails with it', async () => {
    const edit = new TitleEdit('Paint fence', unset);
    let fail = (): void => undefined;
    const save = (): Promise<Validated<void>> =>
      new Promise((_, reject) => {
        fail = () => {
          reject(new Error('store-full'));
        };
      });
    edit.type('Stain fence');
    const first = edit.commit(save);
    const second = edit.commit(save);
    fail();
    await expect(first).rejects.toThrow('store-full');
    await expect(second).rejects.toThrow('store-full');
  });

  test('commitOrFail rejects when the title is refused, and not once it is saved', async () => {
    const edit = new TitleEdit('Paint fence', unset);
    edit.type('x'.repeat(10));
    await expect(
      edit.commitOrFail(() =>
        Promise.resolve({ ok: false, errors: [{ field: 'title', code: 'too-long' }] }),
      ),
    ).rejects.toThrow('errors.too-long');
    await edit.commitOrFail(() => Promise.resolve(ok));
    expect(edit.error).toBeNull();
  });

  test('a read-only field with nothing typed saves nothing', async () => {
    const edit = new TitleEdit('Paint fence', unset);
    const { saves, save } = recorder();
    await edit.blur(save);
    expect(saves).toEqual([]);
  });

  test('Enter then leaving the field saves once', async () => {
    const edit = new TitleEdit('Paint fence', unset);
    const { saves, save, finish } = recorder();
    edit.type('Stain fence');
    const enter = edit.commit(save);
    const blur = edit.blur(save);
    finish();
    await Promise.all([enter, blur]);
    expect(saves).toEqual(['Stain fence']);
    expect(edit.typed).toBe('Stain fence');
  });

  test('nothing typed saves nothing', async () => {
    const edit = new TitleEdit('Paint fence', unset);
    const { saves, save } = recorder();
    await edit.commit(save);
    await edit.blur(save);
    expect(saves).toEqual([]);
  });

  test('a change made elsewhere while typing keeps the typing, which is then saved', async () => {
    const edit = new TitleEdit('Paint fence', unset);
    const { saves, save, finish } = recorder();
    edit.type('Stain fence');
    edit.follow('Paint the fence');
    expect(edit.typed).toBe('Stain fence');
    const done = edit.commit(save);
    finish();
    await done;
    expect(saves).toEqual(['Stain fence']);
  });

  test('without typing, the field follows changes made elsewhere', () => {
    const edit = new TitleEdit('Paint fence', unset);
    edit.follow('Paint the fence');
    expect(edit.typed).toBe('Paint the fence');
  });

  test('after an Undo, the field follows the title back', async () => {
    const edit = new TitleEdit('Paint fence', unset);
    const { save, finish } = recorder();
    edit.type('Stain fence');
    const done = edit.commit(save);
    finish();
    await done;
    edit.follow('Stain fence');
    await edit.blur(save);
    // Undo puts the old title back.
    edit.follow('Paint fence');
    expect(edit.typed).toBe('Paint fence');
  });

  test('Enter again after an Undo saves the title again', async () => {
    const edit = new TitleEdit('Paint fence', unset);
    const { saves, save, finish } = recorder();
    edit.type('Stain fence');
    let done = edit.commit(save);
    finish();
    await done;
    edit.follow('Stain fence');
    edit.follow('Paint fence');
    edit.type('Stain fence');
    done = edit.commit(save);
    finish();
    await done;
    expect(saves).toEqual(['Stain fence', 'Stain fence']);
  });

  test('Enter after typing back to the saved title saves nothing', async () => {
    const edit = new TitleEdit('Paint fence', unset);
    const { saves, save, finish } = recorder();
    edit.type('Stain fence');
    const done = edit.commit(save);
    finish();
    await done;
    edit.type('Stain the fence');
    edit.type('Stain fence');
    await edit.commit(save);
    expect(saves).toEqual(['Stain fence']);
    // The typing is no longer unsaved: the field follows again.
    edit.follow('Paint fence');
    expect(edit.typed).toBe('Paint fence');
  });

  test('a refused title stays, with its error', async () => {
    const edit = new TitleEdit('Paint fence', unset);
    edit.type('');
    await edit.commit(() =>
      Promise.resolve({ ok: false, errors: [{ field: 'title', code: 'required' }] }),
    );
    expect(edit.error).toBe('errors.required');
    edit.follow('Paint the fence');
    expect(edit.typed).toBe('');
  });

  test('typing on while saving keeps the newer typing unsaved', async () => {
    const edit = new TitleEdit('Paint fence', unset);
    const { saves, save, finish } = recorder();
    edit.type('Stain fence');
    const done = edit.commit(save);
    edit.type('Stain the fence');
    finish();
    await done;
    edit.follow('Stain fence');
    expect(edit.typed).toBe('Stain the fence');
    const again = edit.commit(save);
    finish();
    await again;
    expect(saves).toEqual(['Stain fence', 'Stain the fence']);
  });

  test('cancelling drops the typing and its error, and leaving then saves nothing', async () => {
    const edit = new TitleEdit('Charger', unset);
    const { saves, save } = recorder();
    edit.type('');
    edit.error = 'errors.required';
    edit.cancel();
    expect(edit.typed).toBe('Charger');
    expect(edit.error).toBeNull();
    await edit.blur(save);
    expect(saves).toEqual([]);
  });

  test.each(['Enter', 'leaving the field'])(
    'a newer title that arrives while a rename saves shows once it has saved (%s)',
    async (how) => {
      const edit = new TitleEdit('Paint fence', unset);
      const { save, finish } = recorder();
      edit.type('Stain fence');
      const done = how === 'Enter' ? edit.commit(save) : edit.blur(save);
      edit.follow('Paint the fence');
      expect(edit.typed).toBe('Stain fence');
      finish();
      await done;
      expect(edit.typed).toBe('Paint the fence');
      // Nothing is unsaved: the field goes on following.
      edit.follow('Paint the gate');
      expect(edit.typed).toBe('Paint the gate');
    },
  );

  test('a rename that shows while it saves stays shown', async () => {
    const edit = new TitleEdit('Paint fence', unset);
    const { save, finish } = recorder();
    edit.type('Stain fence');
    const done = edit.blur(save);
    edit.follow('Paint the fence');
    edit.follow('Stain fence');
    finish();
    await done;
    expect(edit.typed).toBe('Stain fence');
  });

  describe('the operation a save is based on', () => {
    /** Titles set by op-1, op-2 and so on, and an edit of the first; `arrives` sets the next. */
    function editing(title: string) {
      let count = 1;
      const bases: (Id | null)[] = [];
      const edit = new TitleEdit(title, () => `op-${String(count)}`);
      return {
        edit,
        bases,
        arrives: (next: string) => {
          count += 1;
          edit.follow(next);
        },
        save: (_title: string, basedOn: Id | null): Promise<Validated<void>> => {
          bases.push(basedOn);
          return Promise.resolve(ok);
        },
      };
    }

    test('is the one typed over, not one that arrived while typing', async () => {
      const { edit, bases, arrives, save } = editing('Paint fence');
      edit.type('Stain fence');
      arrives('Paint the fence');
      edit.type('Stain the fence');
      await edit.commit(save);
      expect(bases).toEqual(['op-1']);
    });

    test('is the one that arrived, typing after the field showed it', async () => {
      const { edit, bases, arrives, save } = editing('Paint fence');
      arrives('Paint the fence');
      edit.type('Stain the fence');
      await edit.commit(save);
      expect(bases).toEqual(['op-2']);
    });

    test('is still the one typed over, typing on after one arrived during a save', async () => {
      const { edit, bases, arrives, save } = editing('Paint fence');
      edit.type('Stain fence');
      const saved = edit.commit(async (title, basedOn) => {
        const result = await save(title, basedOn);
        arrives('Paint the fence');
        // Typed before the field could show the one that arrived.
        edit.type('Stain fences');
        return result;
      });
      await saved;
      edit.type('Stain the fences');
      await edit.commit(save);
      expect(bases).toEqual(['op-1', 'op-1']);
      expect(edit.typed).toBe('Stain the fences');
    });

    test('is the one that arrived during a save, typing after the field showed it', async () => {
      const { edit, bases, arrives, save } = editing('Paint fence');
      edit.type('Stain fence');
      await edit.commit((title, basedOn) => {
        arrives('Paint the fence');
        return save(title, basedOn);
      });
      expect(edit.typed).toBe('Paint the fence');
      edit.type('Paint the fences');
      await edit.commit(save);
      expect(bases).toEqual(['op-1', 'op-2']);
    });

    test('is the one that arrived, typing again after Escape', async () => {
      const { edit, bases, arrives, save } = editing('Paint fence');
      edit.type('Stain fence');
      arrives('Paint the fence');
      edit.cancel();
      edit.type('Stain the fence');
      await edit.blur(save);
      expect(bases).toEqual(['op-2']);
    });
  });
});
