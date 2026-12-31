# Plan 11: Natural-language entry in titles

Date: 2026-12-30. The author answered nine questions on 2026-12-30 and approved this design; their answers are in [Natural-language entry](../../features/tasks/natural-language-entry.md). Calls the author didn't make are marked "builder's call".

## Intent

Plan 11 of the [v1 build order](2026-12-15-v1-build-order-design.md). Typing "Call plumber tomorrow at 3pm #Home @phone" is the fastest way to capture a task with its details. Date fields already read typed dates (plan 5); this plan reads them, and lists, tags and deadlines, inside a title.

## Goals

- **Details typed in a title** are recognized, highlighted and shown before saving, both in the create dialog and when editing a title in task detail.
- **A menu of lists and tags** while typing after `#` or `@`, which can also make a new one.
- **Easy to refuse:** a click takes a false match back, and a setting turns all of it off.

## Non-goals

- Reminders in titles (`!`, plan 15), priority (v2), and languages other than English (v2). `#`, `@` and `{}` work in any language, but the dates inside them are English.
- Subtask titles: subtasks have no dates, list or tags of their own.
- Typed dates in the command palette or in search. "Add task …" there opens the create dialog, which reads what was typed.

## Anti-goals

- **A detail set without being seen.** Everything that will be saved shows first.
- **Text that disappears.** Only what is highlighted leaves the title.
- **An old title changing a task.** Words that were there before the edit do nothing.

## Approaches

**Highlighting inside the text box**

1. A copy of the text behind an ordinary text box, drawn with the highlights: phone keyboards and undo work by themselves, but the highlights can't have padding or a gap between them, as the letters can't move. This was the builder's first choice.
2. **An editable page element of our own** (chosen, author, 2026-12-30): the box holds plain text only, and the recognized words are cells inside it, with real padding and a gap, easy to tell apart and to press. It needs its own undo, and care with the caret, pasting and phone keyboards. A prototype did all of that on desktop and with Google's keyboard in the Android emulator: autocorrect, suggestions, Backspace, holding it, tapping a cell, copy and paste.
3. A text-editor library: does the same with a new dependency for one line of text. CodeMirror 6 is the fallback, then ProseMirror, if our own box fails on a real phone.

**Finding a date in a title**

1. **Try runs of words against the date fields' own parser** (chosen, builder's call): the title and the date fields can't disagree. Trying 855 runs of a 90-word title took 22 ms on the author's computer; words that can't start a date are skipped first, for phones.
2. Let chrono search the whole title: it knows nothing of our recurrences, "next friday" or account time zone.

## Design

See [the wireframe](wireframes/2026-12-30-natural-language-entry.html) for the layout, and [recognized words as cells](wireframes/2026-12-30-recognized-words-cells.html), 1, for how they look and behave.

### Reading a title (`packages/domain`)

One function takes the title, the lists and tags, what has been dismissed or picked, and which characters are new. It returns the parts found (their place, kind and value) and the title without them.

- **Order:** `{…}` first, then `#` and `@`, then the words that name a deadline or prioritize date, then dates in what is left. Parts never overlap.
- **`#` and `@`** count at the start of the title or after a space, so "C#" and "a@b.com" don't.
- **A date** is the longest run of whole words a date field accepts. A length alone ("2 weeks", "a day") never counts, and a bare fraction ("1/2") only inside `{}`, or after "by" or "due". Of several, the last one that isn't dismissed counts, and likewise for deadlines, prioritize dates and lists. All tags count.
- **"start"** and **"starting"** before a schedule date go with it (author, 2026-12-30). As a title's first word, "start" and "prioritize" need an "on", else they are the task; after "to", "and" or "or" they always are (builder's call).
- **"by", "due", "deadline" and "prioritize"** need a date right after them, with or without "on". They and `{…}` take one-off dates only: `{…}`, "by" and "due" with a recurrence stay in the title, and after "deadline" or "prioritize" the recurrence counts.
- **A duration** counts with a date ("tomorrow for 30m"), not alone, as in the Schedule field.
- **What is left** has its spaces tidied. If nothing is left, the task isn't saved and the user is told a title is required.
- **The 500-character limit** is checked on what is left.
- **Fixes in the date parser,** for date fields too (builder's calls): "last monday" gives the coming Monday, and will give the one that has passed, as "yesterday" does; "on may 5" will be understood; "2 a" and "5 p" will no longer be times, so "Take 2 a day" stays whole; "every night at 9" will be 21:00, not 09:00.
- **"End of next week"** is that Friday in every field, as the picker's button is; chrono gives a Saturday (builder's call).
- **"Next week"** as a deadline is that week's Friday, in date fields too, not its first day. The prioritize picker's "End of next week" becomes "Next week", its first day, to match (author, 2026-12-30).

### What is new, when editing

Each change to the box marks what was typed or pasted as new. A part counts when at least one of its characters is new, so adding "3pm" after an old "tomorrow" reads "tomorrow 3pm". A title filled in by converting a subtask counts as old; one carried over from search counts as new.

### Dismissing

- Clicking a highlighted part dismisses it. The date before it, if there is one, then counts again, and can be dismissed too (author, 2026-12-30).
- The first Backspace or Delete on a part dismisses it, taking no letter (author, 2026-12-30).
- Typing in a dismissed word makes it count again; deleting from it doesn't.
- Undo and redo are the box's own, and bring parts back as they were. A value a chip replaced doesn't come back (builder's call).
- **From the keyboard and for screen readers,** each value read from the title has a ✕ on its chip, "Keep "tomorrow" in the title" (builder's call).

### The menu

- Opens after `#` or `@`, under the box; on phones above the sheet, in place of the matching tasks.
- Lists the matching names with their icon, color and owner. The last row offers to create the name typed, unless there is one.
- The arrow keys move through it, Enter or Tab picks, Escape closes only the menu. With no row chosen, Tab moves on as usual.
- **Enter adds the task instead** when the full name of one list or tag has been typed, or when only "Create" is offered: a new list or tag is never made by accident (builder's call).
- For several with the same name, none is chosen until the user moves to one. Enter, Add and ↑ then add nothing and keep the menu open, until one is picked or Escape leaves the name as text (builder's call).
- It closes once a name is complete and the text goes on, unless a longer name still fits. Android's Back closes it first.
- A new list or tag is made together with the task, so one Undo takes back both.
- When editing a title, only lists the task can be moved to are offered, and a new one only to the task's owner.

### Create dialog

- The chips show the values read from the title as it's typed.
- Of a chip and typed text, the last one counts. A typed value that is deleted or dismissed gives the chip back what was picked before it (builder's call).
- Possible duplicates are looked up by the title without the parts.
- If adding fails, the title comes back as it was typed.

### Editing a title in task detail

- **Escape** first closes the menu, then drops unsaved typing, then closes the dialog. Today it closes the dialog and saves the typing (builder's call).
- If a title is refused as the dialog closes, a notice says it wasn't saved.
- A line under the title shows what saving will change, such as "Tomorrow ✕ · Move to Garage ✕", only while something is recognized.
- Enter, or leaving the field, saves the title and the details as one action, with one Undo. If any part is refused, such as a recurrence on a linked task, nothing is saved and the reason shows under the title.
- A new date replaces the old one, and a one-off date replaces a recurrence, as in the Schedule field. Tags are added; none are removed.
- `#List` moves the task as the list picker does today, with Undo and no warning. The message about who gains or loses access comes to both with Sharing (plan 17).

### The setting

"Recognize details in titles", under Settings, Tasks; on by default, and can differ per device. Off, titles are plain text and no menu opens. Date fields aren't affected.

## Testing

- An acceptance test for each scenario in scope, named after it.
- Unit tests of reading a title: each kind of part, their order, overlaps, names with spaces and same names, new and old characters, dismissals, and ordinary titles that must stay whole.
- Two devices: a title edit that sets a date while another device changes the date.
- Browser tests: copying gives the plain title, the caret stays put as cells come and go, over three wrapped lines and when scrolled; an input method; the menu by keyboard; desktop and phone sizes; dark and light.
- A 500-character title: no visible delay while typing.

## Docs to update

- [Natural-language entry](../../features/tasks/natural-language-entry.md), [Create a task](../../features/tasks/create-task.md), [Edit a task](../../features/tasks/edit-task.md), [Personalization](../../features/app/personalization.md), [Typed dates](../../design-decisions/typed-dates.md).
- [Open items](../../open-items.md) and the [build order](2026-12-15-v1-build-order-design.md).
