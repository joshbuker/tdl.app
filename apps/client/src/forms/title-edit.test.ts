import type { Id, Validated } from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import { TitleDraft } from './title-draft.ts';
import { CHOOSE_NAME_KEY, TitleEdit, type TitleTyping } from './title-edit.ts';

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

describe('TitleEdit with details typed in the title', () => {
  // Thursday 24 December 2026, 12:00 in London.
  const dates = {
    now: Temporal.Instant.from('2026-12-24T12:00:00Z'),
    timeZone: 'Europe/London',
    weekStart: 1,
    schedule: null,
  };

  /** A title's edit and its box, which tells it of each change, as TitleField has them. */
  function setUp(title: string) {
    const draft = new TitleDraft();
    const read = () =>
      draft.read({
        lists: ['Home', 'Home', 'Garage'].map((name, i) => ({ id: `${name}-${i}`, title: name })),
        tags: [],
        dates,
        repeats: true,
      });
    const told: { edit?: TitleEdit<string> } = {};
    const typing: TitleTyping<string> = {
      get text() {
        return draft.text;
      },
      get hasDetails() {
        return read().parts.length > 0;
      },
      get isWaiting() {
        return read().ambiguous.length > 0;
      },
      outcome: (result) => (result.ok ? { saved: result.value } : { refused: 'why' }),
      snapshot: () => draft.snapshot(),
      reset(text, old) {
        draft.reset(text, old);
        told.edit?.changed();
      },
    };
    const edit = new TitleEdit(title, unset, typing);
    told.edit = edit;
    /** The titles saved, without their details; each is stored as it is. */
    const saves: string[] = [];
    let waiting: (() => void)[] = [];
    let isSlow = false;
    const save = async (): Promise<Validated<string>> => {
      const { title: value } = read();
      saves.push(value);
      if (isSlow) await new Promise<void>((resolve) => waiting.push(resolve));
      return { ok: true, value };
    };
    return {
      edit,
      draft,
      saves,
      save,
      type: (text: string): void => {
        draft.type(text, text.length, 'other');
        edit.changed();
      },
      /** Something else done in the box: an undo, a dismissal or a pick. */
      act: (change: () => void): void => {
        change();
        edit.changed();
      },
      cells: (): string[] => read().parts.map(({ start, end }) => draft.text.slice(start, end)),
      hold: (): void => {
        isSlow = true;
      },
      finish: async (): Promise<void> => {
        for (const resolve of waiting) resolve();
        waiting = [];
        await new Promise((resolve) => setTimeout(resolve));
      },
    };
  }

  const refuse = (code: 'linked'): Promise<Validated<string>> =>
    Promise.resolve({ ok: false, errors: [{ field: 'recurrence', code }] });

  test('shows the stored title as old text, with nothing to save or undo', async () => {
    const { edit, draft, cells, save, saves } = setUp('Read Tomorrow');
    expect([edit.typed, draft.text, cells()]).toEqual(['Read Tomorrow', 'Read Tomorrow', []]);
    expect(edit.dirty).toBe(false);
    expect(draft.undo()).toBe(false);
    await edit.blur(save);
    expect(saves).toEqual([]);
  });

  test('only details typed: they are saved, and leave the box', async () => {
    const { edit, draft, type, cells, save, saves } = setUp('Call plumber');
    type('Call plumber tomorrow');
    expect(edit.dirty).toBe(true);
    await edit.commit(save);
    expect(saves).toEqual(['Call plumber']);
    expect([edit.typed, draft.text, cells(), edit.dirty]).toEqual([
      'Call plumber',
      'Call plumber',
      [],
      false,
    ]);
    // Nothing brings the saved word back.
    expect(draft.undo()).toBe(false);
  });

  test('an old date deleted and typed again is saved, though the text is the stored title', async () => {
    const { edit, type, cells, save, saves } = setUp('Read Tomorrow');
    type('Read ');
    type('Read Tomorrow');
    expect(cells()).toEqual(['Tomorrow']);
    await edit.commit(save);
    expect(saves).toEqual(['Read']);
    expect(edit.typed).toBe('Read');
  });

  test('back to the stored title without details saves nothing, and is old text again', async () => {
    const { edit, draft, type, act, cells, save, saves } = setUp('Read Tomorrow');
    type('Read ');
    type('Read Tomorrow');
    act(() => {
      draft.dismiss({ start: 5, end: 13 }, null);
    });
    await edit.blur(save);
    expect(saves).toEqual([]);
    expect(edit.dirty).toBe(false);
    expect(draft.undo()).toBe(false);
    expect(cells()).toEqual([]);
  });

  test('saved with Enter, then on leaving the field, saves once', async () => {
    const { edit, type, save, saves, hold, finish } = setUp('Call plumber');
    hold();
    type('Call plumber tomorrow');
    const entered = edit.commit(save);
    const left = edit.blur(save);
    await finish();
    await Promise.all([entered, left]);
    await edit.blur(save);
    expect(saves).toEqual(['Call plumber']);
  });

  test('a word dismissed while the same text is being saved is another edit', async () => {
    const { edit, draft, type, act, save, saves, hold, finish } = setUp('Call plumber');
    hold();
    type('Call plumber tomorrow');
    const first = edit.commit(save);
    act(() => {
      draft.dismiss({ start: 13, end: 21 }, null);
    });
    const second = edit.commit(save);
    await finish();
    await Promise.all([first, second]);
    expect(saves).toEqual(['Call plumber', 'Call plumber tomorrow']);
  });

  test('typing on while it saves stays, with its details, and is saved after', async () => {
    const { edit, type, cells, save, saves, hold, finish } = setUp('Call plumber');
    hold();
    type('Call plumber tomorrow');
    const first = edit.commit(save);
    type('Call plumber tomorrow #Garage');
    await finish();
    await first;
    expect([edit.typed, edit.dirty]).toEqual(['Call plumber tomorrow #Garage', true]);
    expect(cells()).toEqual(['tomorrow', '#Garage']);
    const second = edit.commit(save);
    await finish();
    await second;
    expect(saves).toEqual(['Call plumber', 'Call plumber']);
    expect(edit.typed).toBe('Call plumber');
  });

  test('a save that does not say what title it stored does not compile', () => {
    const { edit } = setUp('Call plumber');
    // @ts-expect-error -- the box would have no title to show
    void edit.commit(() => Promise.resolve(ok));
    // A plain text box shows what was typed.
    void new TitleEdit('Call plumber', unset).commit(() => Promise.resolve(ok));
  });

  test('Escape drops the typing, its details and its error, with nothing to undo', async () => {
    const { edit, draft, type, cells, save, saves } = setUp('Call plumber');
    type('Call plumber every monday');
    await edit.commit(() => refuse('linked'));
    expect(edit.error).toBe('why');
    edit.cancel();
    expect([draft.text, edit.typed, edit.error, edit.dirty]).toEqual([
      'Call plumber',
      'Call plumber',
      null,
      false,
    ]);
    expect(cells()).toEqual([]);
    expect(draft.undo()).toBe(false);
    await edit.blur(save);
    expect(saves).toEqual([]);
  });

  test('a title changed elsewhere shows as old text, unless something is typed', () => {
    const { edit, draft, type, act, cells } = setUp('Call plumber');
    type('Call plumber!');
    act(() => draft.undo());
    edit.cancel();
    edit.follow('Call Tomorrow');
    expect([draft.text, cells(), edit.dirty]).toEqual(['Call Tomorrow', [], false]);
    expect(draft.undo()).toBe(false);
    expect(draft.redo()).toBe(false);

    type('Call Tomorrow friday');
    edit.follow('Ring');
    expect(draft.text).toBe('Call Tomorrow friday');
    edit.cancel();
    expect(draft.text).toBe('Ring');
  });

  test('a refused part keeps all that was typed, and the next change clears its reason', async () => {
    const { edit, type, cells } = setUp('Call plumber');
    type('Call plumber every monday');
    await edit.blur(() => refuse('linked'));
    expect([edit.typed, edit.error, edit.dirty]).toEqual([
      'Call plumber every monday',
      'why',
      true,
    ]);
    expect(cells()).toEqual(['every monday']);
    type('Call plumber monday');
    expect(edit.error).toBeNull();
  });

  test('leaving with a name that several have saves nothing, and says so until one is picked', async () => {
    const { edit, draft, type, act, save, saves } = setUp('Sweep');
    type('Sweep #Home');
    await edit.blur(save);
    expect([saves, edit.error, edit.typed]).toEqual([[], CHOOSE_NAME_KEY, 'Sweep #Home']);
    act(() => {
      draft.pick({ start: 6, end: 11, kind: 'list' }, { id: 'Home-1', title: 'Home' });
    });
    expect(edit.error).toBeNull();
    await edit.blur(save);
    expect(saves).toEqual(['Sweep']);
  });

  test('another of the same name picked while the first is being saved is another edit', async () => {
    const { edit, draft, type, act, save, saves, hold, finish } = setUp('Sweep');
    const pick = (id: string) => (): void => {
      draft.pick({ start: 6, end: 11, kind: 'list' }, { id, title: 'Home' });
    };
    type('Sweep #Home');
    act(pick('Home-0'));
    hold();
    const first = edit.commit(save);
    act(() => draft.undo());
    act(pick('Home-1'));
    const second = edit.commit(save);
    await finish();
    await Promise.all([first, second]);
    expect(saves).toHaveLength(2);
  });

  test('a page that goes away saves a name that several have as text, and the rest', async () => {
    const { edit, type, save, saves } = setUp('Sweep');
    type('Sweep #Home tomorrow');
    await edit.commitOrFail(save);
    expect(saves).toEqual(['Sweep #Home']);
    expect([edit.typed, edit.error]).toEqual(['Sweep #Home', null]);
  });

  test('closing says why the title was not saved, or nothing when it was', async () => {
    const refused = setUp('Sweep');
    refused.type('Sweep every monday');
    expect(await refused.edit.close(() => refuse('linked'))).toBe('why');
    // Told on leaving the field already; the dialog closing says it where it still shows.
    expect(await refused.edit.close(() => refuse('linked'))).toBe('why');

    const shared = setUp('Sweep');
    shared.type('Sweep #Home');
    expect(await shared.edit.close(shared.save)).toBe(CHOOSE_NAME_KEY);
    expect(shared.saves).toEqual([]);

    const saved = setUp('Sweep');
    expect(await saved.edit.close(saved.save)).toBeNull();
    saved.type('Sweep tomorrow');
    expect(await saved.edit.close(saved.save)).toBeNull();
    expect(saved.saves).toEqual(['Sweep']);
  });
});
