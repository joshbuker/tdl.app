import type { Named, TitlePart } from '@tdl/domain';
import { beforeEach, describe, expect, test } from 'vitest';
import { isReactive, reactive, watchEffect } from 'vue';
import {
  partToDismiss,
  TitleDraft,
  type TitleReadContext,
  type TypingKind,
} from './title-draft.ts';

const HOME: Named = { id: 'home', title: 'Home' };
const HOME_GARAGE: Named = { id: 'home-garage', title: 'Home Garage' };
const BOBS_HOME: Named = { id: 'bobs-home', title: 'Home' };
const GARAGE: Named = { id: 'garage', title: 'Garage' };
const PHONE: Named = { id: 'phone', title: 'phone' };

const context = (lists: readonly Named[] = [HOME, GARAGE]): TitleReadContext => ({
  lists,
  tags: [PHONE],
  repeats: true,
  dates: {
    // A Thursday.
    now: Temporal.Instant.from('2026-12-24T15:00Z'),
    timeZone: 'Europe/London',
    weekStart: 1,
    schedule: null,
  },
});

let time = 0;
let draft: TitleDraft;

beforeEach(() => {
  time = 0;
  draft = new TitleDraft(() => time);
});

/** Types letters one after another at a place: the end, unless said otherwise. */
function type(text: string, at = draft.text.length): void {
  let caret = at;
  for (const letter of text.split('')) {
    draft.type(draft.text.slice(0, caret) + letter + draft.text.slice(caret), caret + 1, 'insert');
    caret++;
  }
}

/** Replaces the text between two places at once, with the caret after it. */
function put(start: number, end: number, text: string, kind: TypingKind = 'other'): void {
  const next = draft.text.slice(0, start) + text + draft.text.slice(end);
  draft.type(next, start + text.length, kind);
}

/** Presses Backspace after the first `found`, that many times. */
function erase(found: string, times = 1): void {
  let caret = draft.text.indexOf(found) + found.length;
  for (let i = 0; i < times; i++, caret--) put(caret - 1, caret, '', 'delete');
}

const typedBefore = (text: string): void => draft.reset(text, true);

const read = (lists?: readonly Named[]) => draft.read(context(lists));

/** What counts: each part's kind and text. */
const counted = (lists?: readonly Named[]): string[] =>
  read(lists).parts.map(({ kind, start, end }) => `${kind}: ${draft.text.slice(start, end)}`);

const partCalled = (text: string): TitlePart => {
  const part = read().parts.find(({ start, end }) => draft.text.slice(start, end) === text);
  if (part === undefined) throw new Error(`"${text}" isn't recognized`);
  return part;
};

const dismiss = (text: string): void => {
  const part = partCalled(text);
  draft.dismiss(part, part.end);
};

const undoAll = (): string[] => {
  const texts: string[] = [];
  while (draft.undo()) texts.push(draft.text);
  return texts;
};

describe('what counts', () => {
  test('nothing at first; then what was typed', () => {
    expect([draft.text, draft.caret]).toEqual(['', 0]);
    expect(read()).toEqual({ parts: [], ambiguous: [], title: '' });
    type('Call plumber tomorrow at 3pm #Home @phone');
    expect(counted()).toEqual(['schedule: tomorrow at 3pm', 'list: #Home', 'tag: @phone']);
    expect(read().title).toBe('Call plumber');
  });

  test('text carried over as new counts, and an old title does not', () => {
    draft.reset('Call tomorrow', false);
    expect(counted()).toEqual(['schedule: tomorrow']);
    draft.reset('Call tomorrow', true);
    expect(counted()).toEqual([]);
    expect(draft.caret).toBe('Call tomorrow'.length);
  });

  test('correcting "Raed" to "Read" leaves the old words alone', () => {
    typedBefore('Raed Tomorrow and Tomorrow');
    put(1, 3, '', 'delete');
    type('ea', 1);
    expect(draft.text).toBe('Read Tomorrow and Tomorrow');
    expect(counted()).toEqual([]);
  });

  test.each([4, 26, 0, null])(
    'a whole word corrected at once leaves them alone, wherever the caret is (%s)',
    (caret) => {
      typedBefore('Raed Tomorrow and Tomorrow');
      draft.type('Read Tomorrow and Tomorrow', caret, 'other');
      expect(counted()).toEqual([]);
      draft.type('Reed Tomorrow and Tomorrow', caret, 'insert');
      expect(counted()).toEqual([]);
    },
  );

  test('typing before, between and after old words leaves them alone', () => {
    typedBefore('Tomorrow and Tomorrow #Home');
    type('Read ', 0);
    type('also ', 'Read Tomorrow and '.length);
    type(' again');
    expect(draft.text).toBe('Read Tomorrow and also Tomorrow #Home again');
    expect(counted()).toEqual([]);
  });

  test('typing in an old word makes it count', () => {
    typedBefore('Call tomorow');
    type('r', 'Call tomor'.length);
    expect(counted()).toEqual(['schedule: tomorrow']);
  });

  test('"3pm" typed after an old "tomorrow" counts with it', () => {
    typedBefore('Call plumber tomorrow');
    type(' 3pm');
    expect(counted()).toEqual(['schedule: tomorrow 3pm']);
  });

  test('deleting makes nothing count', () => {
    typedBefore('Call to morrow or friday or #Homes');
    erase('to ');
    erase('or ', 3);
    erase('#Homes');
    expect(draft.text).toBe('Call tomorrow friday or #Home');
    expect(counted()).toEqual([]);
  });

  test('a space that is left between old words makes nothing count', () => {
    typedBefore('Lunch tomorrow 3pm #HomeGarage');
    type('x ', 'Lunch tomorrow '.length);
    erase('x');
    expect(draft.text).toBe('Lunch tomorrow  3pm #HomeGarage');
    expect(counted()).toEqual([]);
    type(' ', 'Lunch tomorrow  3pm #Home'.length);
    expect(counted([HOME, HOME_GARAGE])).toEqual([]);
    expect(draft.nameAt(draft.text.length)).toBeNull();
  });

  test('names and dates typed with spaces count', () => {
    type('Lunch tomorrow at 3pm #Home Garage');
    expect(counted([HOME, HOME_GARAGE])).toEqual([
      'schedule: tomorrow at 3pm',
      'list: #Home Garage',
    ]);
    typedBefore('Lunch');
    put(5, 5, ' next monday #Home Garage');
    expect(counted([HOME, HOME_GARAGE])).toEqual(['schedule: next monday', 'list: #Home Garage']);
  });

  test('pasting makes what was pasted count, and nothing else', () => {
    typedBefore('Meet tomorrow');
    put(4, 4, ' #Garage');
    expect(counted()).toEqual(['list: #Garage']);
    put(0, 4, 'See');
    expect(draft.text).toBe('See #Garage tomorrow');
    expect(counted()).toEqual(['list: #Garage']);
  });

  test('a copy pasted before or after the same old words is what counts', () => {
    typedBefore('Meet tomorrow');
    put(4, 4, ' tomorrow');
    expect(read().parts.map(({ start }) => start)).toEqual([5]);
    typedBefore('Meet tomorrow');
    put(13, 13, ' tomorrow');
    expect(read().parts.map(({ start }) => start)).toEqual([14]);
  });

  test('cutting an old word and pasting it back makes it count', () => {
    typedBefore('Meet tomorrow');
    put(4, 13, '');
    expect(counted()).toEqual([]);
    put(4, 4, ' tomorrow');
    expect(counted()).toEqual(['schedule: tomorrow']);
  });

  test('replacing everything keeps what both texts share as it was', () => {
    typedBefore('Read Tomorrow');
    put(0, 13, 'Read Tomorrow');
    expect(counted()).toEqual([]);
    put(0, 13, 'Meet Tomorrow');
    expect(counted()).toEqual([]);
    put(0, 13, 'Sweep #Garage');
    expect(counted()).toEqual(['list: #Garage']);
  });

  test('going back to earlier text by typing is an edit like any other', () => {
    typedBefore('Call friday');
    erase('friday', 6);
    type('monday');
    expect(counted()).toEqual(['schedule: monday']);
    erase('monday', 6);
    type('friday');
    expect(draft.text).toBe('Call friday');
    expect(counted()).toEqual(['schedule: friday']);
  });

  test('line breaks become spaces', () => {
    draft.type('Call\r\nplumber\ntomorrow\n', 6, 'other');
    expect(draft.text).toBe('Call plumber tomorrow ');
    expect(draft.caret).toBe(5);
    expect(counted()).toEqual(['schedule: tomorrow']);
    typedBefore('Call\ntomorrow');
    type('!');
    expect(counted()).toEqual([]);
  });

  test('the same text again changes nothing', () => {
    type('Call');
    draft.undo();
    draft.type('', 0, 'insert');
    expect(draft.redo()).toBe(true);
    expect(draft.text).toBe('Call');
  });
});

describe('a letter among the same letters', () => {
  /** Where the letters are that were typed in this edit. */
  const placesNew = (): number[] =>
    draft.snapshot().marks.flatMap((mark, i) => (mark === 0 ? [i] : []));

  test.each([1, 2, 3, 4])('typed in "aaa", with the caret then at %i', (caret) => {
    typedBefore('aaa');
    draft.type('aaaa', caret, 'insert');
    expect(placesNew()).toEqual([caret - 1]);
  });

  test.each([0, 1, 2])('deleted from "aaa" with the caret then at %i', (caret) => {
    typedBefore('aa');
    type('a', caret);
    expect(placesNew()).toEqual([caret]);
    draft.type('aa', caret, 'delete');
    expect(draft.text).toBe('aa');
    expect(placesNew()).toEqual([]);
  });

  test.each([0, 1, 2])('deleted from beside the new one, which stays (%i)', (caret) => {
    typedBefore('aa');
    type('a', caret);
    draft.type('aa', caret === 0 ? 1 : 0, 'delete');
    expect(placesNew()).toEqual([caret === 0 ? 0 : caret - 1]);
  });

  test('a letter typed over a selection that starts with it is new', () => {
    typedBefore('Sweep #Home');
    put(6, 11, '#', 'insert');
    expect(draft.nameAt(7)).toEqual({ kind: 'list', start: 6, end: 7, query: '' });
    typedBefore('Sweep #Home tom');
    put(6, 15, 'm', 'insert');
    expect(draft.snapshot().marks.at(-1)).toBe(0);
  });
});

describe('dismissing', () => {
  test('a dismissed part is text, for every kind', () => {
    type('Read Tomorrow');
    dismiss('Tomorrow');
    expect(counted()).toEqual([]);
    expect(read().title).toBe('Read Tomorrow');
    expect(draft.caret).toBe(13);
  });

  test("dismissing a deadline doesn't make its date a schedule", () => {
    type('Report due friday');
    expect(counted()).toEqual(['deadline: due friday']);
    dismiss('due friday');
    expect(counted()).toEqual([]);
  });

  test('typing in it makes it count again; only deleting from it does not', () => {
    type('Call tomorrow');
    dismiss('tomorrow');
    erase('tomorrow');
    expect(counted()).toEqual([]);
    type('w');
    expect(counted()).toEqual(['schedule: tomorrow']);

    dismiss('tomorrow');
    type(' 3pm');
    dismiss('tomorrow 3pm');
    erase('tomorrow 3pm', 4);
    expect(draft.text).toBe('Call tomorrow');
    expect(counted()).toEqual([]);
  });

  test('typing before and after it leaves it as text', () => {
    type('Read Tomorrow');
    dismiss('Tomorrow');
    type('Please ', 0);
    type(' if you can');
    expect(read().title).toBe('Please Read Tomorrow if you can');
  });

  test('only words that go with the date make it count again', () => {
    type('Watch Friday');
    dismiss('Friday');
    type(' Night Lights');
    expect(counted()).toEqual([]);
    expect(read().title).toBe('Watch Friday Night Lights');

    draft.reset('', false);
    type('Call tomorrow');
    dismiss('tomorrow');
    type(' 3pm');
    expect(counted()).toEqual(['schedule: tomorrow 3pm']);
  });

  test('the date before it counts then, and can be dismissed too', () => {
    type('Call doctor about Tuesday appointment');
    expect(counted()).toEqual(['schedule: Tuesday']);
    type(' tomorrow');
    expect(counted()).toEqual(['schedule: tomorrow']);
    dismiss('tomorrow');
    expect(counted()).toEqual(['schedule: Tuesday']);
    dismiss('Tuesday');
    expect(counted()).toEqual([]);
    expect(read().title).toBe('Call doctor about Tuesday appointment tomorrow');
  });

  test('the date before one that is deleted counts too', () => {
    type('Call doctor about Tuesday appointment tomorrow');
    erase('tomorrow');
    expect(counted()).toEqual(['schedule: Tuesday']);
  });

  test('a dismissed deadline whose "y" is typed again is a deadline', () => {
    type('Report deadline friday');
    dismiss('deadline friday');
    erase('friday');
    type('y');
    expect(counted()).toEqual(['deadline: deadline friday']);
  });

  test('a shared name that is dismissed no longer waits for a choice', () => {
    const lists = [HOME, BOBS_HOME];
    type('Sweep #Home');
    expect(read(lists).ambiguous).toEqual([{ start: 6, end: 11, kind: 'list' }]);
    draft.dismiss({ start: 6, end: 11 }, 11);
    expect(read(lists)).toEqual({ parts: [], ambiguous: [], title: 'Sweep #Home' });
  });

  test('without a caret, it goes after the part', () => {
    type('Call tomorrow or not');
    draft.dismiss(partCalled('tomorrow'), null);
    expect(draft.caret).toBe('Call tomorrow'.length);
  });
});

describe('a value picked with a chip', () => {
  test('all dates typed so far are text for it, and other kinds still count', () => {
    type('Call Tuesday or tomorrow #Home due friday');
    draft.overrule('schedule');
    expect(counted()).toEqual(['list: #Home', 'deadline: due friday']);
    draft.overrule('list');
    draft.overrule('deadline');
    expect(counted()).toEqual([]);
  });

  test('another date typed after it counts', () => {
    type('Call tomorrow');
    draft.overrule('schedule');
    type(' or friday');
    expect(counted()).toEqual(['schedule: friday']);
    dismiss('friday');
    expect(counted()).toEqual([]);
  });

  test('a deadline it replaced whose "y" is typed again is a deadline, never a schedule', () => {
    type('Report deadline friday');
    draft.overrule('deadline');
    expect(counted()).toEqual([]);
    erase('friday');
    type('y');
    expect(counted()).toEqual(['deadline: deadline friday']);
  });

  test('undo and redo never bring back what it replaced', () => {
    type('Call tomorrow or friday');
    dismiss('friday');
    draft.undo();
    draft.undo();
    draft.overrule('schedule');
    const seen: string[][] = [counted()];
    while (draft.undo()) seen.push(counted());
    while (draft.redo()) seen.push(counted());
    expect(draft.text).toBe('Call tomorrow or friday');
    expect(seen.flat()).toEqual([]);
  });

  test('a list picked from the menu is replaced too', () => {
    type('Sweep #Ho');
    draft.pick({ start: 6, end: 9, kind: 'list' }, HOME);
    draft.overrule('list');
    expect(read()).toEqual({ parts: [], ambiguous: [], title: 'Sweep #Home ' });
  });
});

describe('picking a name', () => {
  test('it is put in the text, with a space after it and the caret there', () => {
    type('Sweep #ho');
    draft.pick({ start: 6, end: 9, kind: 'list' }, BOBS_HOME);
    expect([draft.text, draft.caret]).toEqual(['Sweep #Home ', 12]);
    expect(read([HOME, BOBS_HOME])).toMatchObject({
      parts: [{ kind: 'list', start: 6, end: 11, name: { id: 'bobs-home' } }],
      ambiguous: [],
      title: 'Sweep',
    });
  });

  test('a space or punctuation that follows is kept, without another space', () => {
    type('Sweep #ho today');
    draft.pick({ start: 6, end: 9, kind: 'list' }, HOME);
    expect([draft.text, draft.caret]).toEqual(['Sweep #Home today', 12]);
    draft.reset('Sweep #ho, then rest', false);
    draft.pick({ start: 6, end: 9, kind: 'list' }, HOME);
    expect([draft.text, draft.caret]).toEqual(['Sweep #Home, then rest', 11]);
    expect(counted()).toEqual(['list: #Home']);
  });

  test('a new one is made only by picking it', () => {
    type('Call @plumb');
    expect(read().parts).toEqual([]);
    draft.pick({ start: 5, end: 11, kind: 'tag' }, { create: 'plumb' });
    expect(read().parts).toEqual([{ kind: 'tag', start: 5, end: 11, name: { create: 'plumb' } }]);
  });

  test('it moves with text typed before it, and stays when typing goes on after it', () => {
    type('#ho');
    draft.pick({ start: 0, end: 3, kind: 'list' }, BOBS_HOME);
    type('Garage');
    type('Sweep ', 0);
    expect(read([HOME, BOBS_HOME, HOME_GARAGE])).toMatchObject({
      parts: [{ start: 6, end: 11, name: { id: 'bobs-home' } }],
      ambiguous: [],
    });
    erase('Garage', 6);
    expect(read([HOME, BOBS_HOME]).ambiguous).toEqual([]);
  });

  test.each([
    ['typing in it', () => type('x', 3), []],
    ['typing right after it', () => type('s', 5), []],
    ['deleting from it', () => erase('#Home'), []],
    ['pasting over it', () => put(0, 5, '#Garage'), []],
    ['deleting its end and typing it again', () => (erase('#Home'), type('e', 4)), [0]],
  ])('%s forgets which one was picked', (_, change, ambiguous) => {
    type('#ho');
    draft.pick({ start: 0, end: 3, kind: 'list' }, BOBS_HOME);
    change();
    const now = read([HOME, BOBS_HOME]);
    expect(now.parts).toEqual([]);
    expect(now.ambiguous.map(({ start }) => start)).toEqual(ambiguous);
  });
});

describe('the name being typed', () => {
  test('where it is, up to the end of its word', () => {
    type('Sweep #Home, then');
    expect(draft.nameAt(6)).toBeNull();
    expect(draft.nameAt(7)).toEqual({ kind: 'list', start: 6, end: 11, query: '' });
    expect(draft.nameAt(9)).toEqual({ kind: 'list', start: 6, end: 11, query: 'Ho' });
    expect(draft.nameAt(11)).toEqual({ kind: 'list', start: 6, end: 11, query: 'Home' });
    expect(draft.nameAt(13)).toEqual({ kind: 'list', start: 6, end: 13, query: 'Home, ' });
    draft.reset('Call @phone', false);
    expect(draft.nameAt(11)).toEqual({ kind: 'tag', start: 5, end: 11, query: 'phone' });
  });

  test('null once picked, whatever longer name there is, until it is typed in', () => {
    type('#Ho');
    draft.pick({ start: 0, end: 3, kind: 'list' }, HOME);
    for (const caret of [3, 5, 6]) expect(draft.nameAt(caret)).toBeNull();
    type('Ga');
    expect(draft.nameAt(8)).toBeNull();
    erase('#Home');
    type('e', 4);
    expect(draft.nameAt(5)).toMatchObject({ query: 'Home' });
  });

  test('null once dismissed, and after a space, until it is typed in', () => {
    type('Sweep #Home');
    dismiss('#Home');
    expect(draft.nameAt(11)).toBeNull();
    type(' ');
    expect(draft.nameAt(12)).toBeNull();
    erase('#Home');
    expect(draft.nameAt(10)).toBeNull();
    type('e', 10);
    expect(draft.nameAt(11)).toMatchObject({ query: 'Home' });
  });

  test('null once its menu is closed, though it still counts, until it is typed in', () => {
    type('Sweep #Home');
    draft.closeMenu(9);
    for (const caret of [8, 9, 11]) expect(draft.nameAt(caret)).toBeNull();
    expect(counted()).toEqual(['list: #Home']);
    type('Please ', 0);
    expect(draft.nameAt(18)).toBeNull();
    type(' ');
    expect(draft.nameAt(19)).toBeNull();
    erase('#Home');
    expect(draft.nameAt(17)).toBeNull();
    type('e', 17);
    expect(draft.nameAt(18)).toMatchObject({ query: 'Home' });
  });

  test('closing the menu where there is none does nothing', () => {
    type('Sweep #Home');
    draft.closeMenu(3);
    expect(draft.nameAt(11)).not.toBeNull();
  });

  test('opened again on a name that waits for a choice only since its menu was closed', () => {
    const lists = [HOME, BOBS_HOME, GARAGE];
    type('Sweep #Home #Garage');
    expect(read(lists).ambiguous).toEqual([]);
    draft.closeMenu(11);
    erase(' #Garage', 8);
    const [waiting] = read(lists).ambiguous;
    expect(waiting).toEqual({ start: 6, end: 11, kind: 'list' });
    expect(draft.nameAt(11)).toBeNull();
    draft.openMenu({ start: 6, end: 11 });
    expect(draft.nameAt(11)).toMatchObject({ query: 'Home' });
    // It's no undo step: the "#Garage" comes back at once.
    draft.undo();
    expect(draft.text).toBe('Sweep #Home #Garage');
  });

  test('opened again when another with the same name appears after it was closed', () => {
    type('Sweep #Home');
    draft.closeMenu(11);
    expect(read([HOME]).ambiguous).toEqual([]);
    expect(read([HOME, BOBS_HOME]).ambiguous).toHaveLength(1);
    draft.openMenu({ start: 6, end: 11 });
    expect(draft.nameAt(11)).toMatchObject({ query: 'Home' });
    expect(read([HOME, BOBS_HOME]).ambiguous).toHaveLength(1);
  });

  test('null in an old name, until it is typed in', () => {
    typedBefore('Sweep #Home');
    expect(draft.nameAt(11)).toBeNull();
    type(' ');
    expect(draft.nameAt(12)).toBeNull();
    type('s', 11);
    expect(draft.nameAt(12)).toMatchObject({ query: 'Homes' });
  });

  test('null for a list that a chip replaced, but not for a tag', () => {
    type('#Home @phone');
    draft.overrule('list');
    expect(draft.nameAt(5)).toBeNull();
    expect(draft.nameAt(12)).toMatchObject({ kind: 'tag' });
  });
});

describe('undo and redo', () => {
  test('nothing to undo or redo at first, or after a reset', () => {
    expect([draft.undo(), draft.redo()]).toEqual([false, false]);
    type('Call');
    typedBefore('Read Tomorrow');
    expect([draft.undo(), draft.redo()]).toEqual([false, false]);
    expect(draft.text).toBe('Read Tomorrow');
  });

  test('typing undoes word by word', () => {
    type('Call Bob now');
    expect(undoAll()).toEqual(['Call Bob ', 'Call ', '']);
    expect(draft.redo()).toBe(true);
    expect([draft.text, draft.caret]).toEqual(['Call ', 5]);
  });

  test('a word that comes with the space before it is a new word too', () => {
    type('Call');
    put(4, 4, ' Bob', 'insert');
    expect(undoAll()).toEqual(['Call', '']);
  });

  test('a pause, another place and another kind of edit each start a new step', () => {
    type('ab');
    time += 999;
    type('c');
    time += 1000;
    type('d');
    type('x', 0);
    erase('x');
    expect(undoAll()).toEqual(['xabcd', 'abcd', 'abc', '']);
  });

  test('letters deleted one after another undo together', () => {
    typedBefore('Call Bob');
    erase('Bob', 3);
    put(0, 1, '', 'delete');
    put(0, 1, '', 'delete');
    expect(draft.text).toBe('ll ');
    expect(undoAll()).toEqual(['Call ', 'Call Bob']);
    expect(draft.caret).toBe(8);
  });

  test('pastes undo one at a time, and what is typed over a selection apart', () => {
    put(0, 0, 'one');
    put(3, 3, 'two');
    put(3, 6, 'x', 'insert');
    type('y');
    expect(undoAll()).toEqual(['onetwo', 'one', '']);
  });

  test('the caret goes back to the change', () => {
    type('Call Bob');
    type('Please ', 0);
    draft.undo();
    expect(draft.caret).toBe(0);
    draft.redo();
    expect(draft.caret).toBe(7);
    draft.undo();
    draft.undo();
    expect([draft.text, draft.caret]).toEqual(['Call ', 5]);
  });

  test('typing after an undo empties the redo list', () => {
    type('Call Bob');
    draft.undo();
    type('Al');
    expect(draft.redo()).toBe(false);
    expect(undoAll()).toEqual(['Call ', '']);
  });

  test('a dismissal and a retyped word come back as they were', () => {
    type('Call tomorrow');
    dismiss('tomorrow');
    erase('tomorrow');
    type('w');
    const seen = [counted()];
    while (draft.text !== 'Call ' && draft.undo()) seen.push(counted());
    // Typed again, the "w" gone, dismissed, as first typed, before the word.
    expect(seen).toEqual([['schedule: tomorrow'], [], [], ['schedule: tomorrow'], []]);
    const again: string[][] = [];
    while (draft.redo()) again.push(counted());
    expect(again).toEqual([['schedule: tomorrow'], [], [], ['schedule: tomorrow']]);
  });

  test('a pick undone has the name being typed again, with the caret after it', () => {
    type('Sweep #Ho');
    type('Please ', 0);
    draft.pick({ start: 13, end: 16, kind: 'list' }, HOME);
    draft.undo();
    expect([draft.text, draft.caret]).toEqual(['Please Sweep #Ho', 16]);
    expect(draft.nameAt(draft.caret)).toMatchObject({ query: 'Ho' });
    draft.redo();
    expect([draft.text, draft.caret]).toEqual(['Please Sweep #Home ', 19]);
    expect(counted()).toEqual(['list: #Home']);
    expect(draft.nameAt(draft.caret)).toBeNull();
  });

  test('picking the name as typed is a step too', () => {
    type('#Home today', 0);
    draft.pick({ start: 0, end: 5, kind: 'list' }, BOBS_HOME);
    expect(read([HOME, BOBS_HOME]).ambiguous).toEqual([]);
    draft.undo();
    expect(draft.text).toBe('#Home today');
    expect(read([HOME, BOBS_HOME]).ambiguous).toHaveLength(1);
  });

  test('old words never count, however much is undone and done again', () => {
    typedBefore('Raed Tomorrow #Home');
    put(0, 19, 'Read');
    put(4, 4, ' Friday');
    dismiss('Friday');
    draft.undo();
    draft.undo();
    draft.undo();
    expect(draft.text).toBe('Raed Tomorrow #Home');
    expect(counted()).toEqual([]);
    draft.redo();
    draft.redo();
    expect(counted()).toEqual(['schedule: Friday']);
  });
});

describe('composing', () => {
  /** A word composed in steps, each replacing the one before. */
  const compose = (steps: readonly string[]): void => {
    const start = draft.text.length;
    for (const step of steps) {
      put(start, draft.text.length, step, 'compose');
      time += 2000;
    }
    // As the box does when the browser says that it's done.
    draft.type(draft.text, draft.text.length, 'compose');
    draft.endComposition();
  };

  test('all of one composition undoes at once, and two in a row one at a time', () => {
    compose(['に', 'にほ', '日本']);
    compose(['ご', '語 x', '語']);
    expect(undoAll()).toEqual(['日本', '']);
  });

  test('typing after it is a step of its own, and what is composed counts', () => {
    type('Call ');
    compose(['tom', 'tomorrow']);
    expect(counted()).toEqual(['schedule: tomorrow']);
    type('s');
    expect(undoAll()).toEqual(['Call tomorrow', 'Call ', '']);
  });
});

describe('keeping it for later', () => {
  test('a snapshot brings back text, dismissals and picks, without the undo list', () => {
    type('Call tomorrow or friday #Ho');
    dismiss('friday');
    draft.pick({ start: 24, end: 27, kind: 'list' }, BOBS_HOME);
    const kept = draft.snapshot();
    const before = read([HOME, BOBS_HOME]);
    draft.reset('', false);
    type('Next');
    draft.restore(kept);
    expect(draft.text).toBe('Call tomorrow or friday #Home ');
    expect(draft.caret).toBe(draft.text.length);
    expect(read([HOME, BOBS_HOME])).toEqual(before);
    expect(before.parts).toHaveLength(2);
    expect([draft.undo(), draft.redo()]).toEqual([false, false]);
    expect(draft.snapshot()).toEqual(kept);
  });

  test('typing on leaves a snapshot as it was', () => {
    type('Call');
    const kept = draft.snapshot();
    expect(Object.isFrozen(kept)).toBe(true);
    const copy = structuredClone(kept);
    type(' tomorrow');
    dismiss('tomorrow');
    draft.overrule('schedule');
    expect(kept).toEqual(copy);
  });
});

test('it works as one of Vue’s reactive objects, whose steps are not watched mark by mark', () => {
  const reactiveDraft = reactive(new TitleDraft());
  const lengths: number[] = [];
  const stop = watchEffect(() => lengths.push(reactiveDraft.text.length), { flush: 'sync' });
  reactiveDraft.type('Call', 4, 'other');
  reactiveDraft.undo();
  reactiveDraft.redo();
  stop();
  expect(lengths).toEqual([0, 4, 0, 4]);
  expect(isReactive(reactiveDraft.snapshot().marks)).toBe(false);
});

describe('partToDismiss', () => {
  const part = (start: number, end: number): TitlePart => ({
    start,
    end,
    kind: 'tag',
    name: { id: `${start}` },
  });
  const parts = [part(2, 5), part(5, 8)];

  // "ab" + two parts that touch + "cd".
  test.each([
    ['before', 1, null, null],
    ['at the start of', 2, null, 2],
    ['inside', 3, 2, 2],
    ['between two', 5, 2, 5],
    ['at the end of', 8, 5, null],
    ['after', 9, null, null],
  ])('%s a part', (_, caret, back, forward) => {
    expect(partToDismiss(parts, caret, true)?.start ?? null).toBe(back);
    expect(partToDismiss(parts, caret, false)?.start ?? null).toBe(forward);
  });
});
