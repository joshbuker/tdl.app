# Natural-language entry

Status: Specified
Release: v1
Related: [Create a task](create-task.md), [Schedule](../scheduling/schedule.md), [Deadlines](../scheduling/deadlines.md), [Prioritize date](../scheduling/prioritize-date.md), [Recurring tasks](../scheduling/recurring-tasks.md), [Reminders](../scheduling/reminders.md)

## Summary

The user can type details in plain language instead of using pickers, both in a task's title ("Call plumber tomorrow at 3pm #Home @phone") and in any date field ("every Monday at 9", "in 2 weeks").

## Design intent

Modeled on Todoist's quick add, so capture stays a single line of typing. #3 had pending tests for natural-language recurrence that were never implemented. Parsed parts are highlighted as the user types, so it's clear what will be pulled out of the title before the task is saved.

## Rules

- When creating a task or editing its title, these are recognized in the title and removed from it:
  - dates, times and durations, which set the [Schedule](../scheduling/schedule.md);
  - recurrence (e.g. "every Monday"), which sets [Recurring tasks](../scheduling/recurring-tasks.md);
  - a list, written `#List`;
  - tags, written `@tag`;
  - a deadline, written `{date}`, or with "by", "due" or "deadline" before the date ("due on Saturday at 5pm", "deadline next week");
  - a [prioritize date](../scheduling/prioritize-date.md), written with "prioritize" before the date ("prioritize on Friday");
  - reminders, written `!time`;
  - a priority, written `p1` to `p4` (see [Priority](../organization/priority.md)) (v2).
- When editing a title, only what is newly typed is recognized. Words that were already in the title stay as they are, so correcting "Raed" in "Raed Tomorrow and Tomorrow" doesn't schedule it (decided 2026-12-30).
- A date counts in a title when a date field would accept the same words, "sat" and "sun" included, except a length of time alone ("2 weeks", "a day") and a bare fraction ("1/2"): "Book 2 weeks holiday" stays whole, while "in 2 weeks" counts. "Within 2 weeks" and "after 2 weeks" stay whole too, though a date field takes them. Inside `{}`, or after "by" or "due", a fraction is a date. A false match is dismissed with a click (decided 2026-12-30).
- A number of one or two digits directly before a day stays in the title, though a date field takes it for a time: "Finish chapter 12 tomorrow at 5pm" is titled "Finish chapter 12" and scheduled for tomorrow at 17:00. What shows that it is a time makes it one: "at 12 tomorrow", "12:00 tomorrow" and "3pm tomorrow", and so does a word like "by" or "due" before it ("by 12 tomorrow"). "12 May" and "12 days from now" are dates.
- "Morning", "afternoon", "evening" and "night" set no time of their own, so they stay in the title: "Call mom tomorrow morning" is titled "Call mom morning" and scheduled for tomorrow. So do "tomorrow, morning" and "tomorrow - morning". They go with the date when they say which time is meant ("tomorrow night at 9"). "Tonight" means today. Date fields accept all of these.
- "From" goes with a date that has a length: "Meeting from 3pm to 5pm" is titled "Meeting". Before any other date it stays: "Leave from 5pm" is titled "Leave from".
- "Around" and "about" between a day or a repeat and a clear time go with the date, and the time counts: "Dinner friday around 7pm" is titled "Dinner" and scheduled for Friday at 19:00. Before a number alone they stay, as it may not be a time: "Ask Ann tomorrow about 5 people". Date fields accept them too.
- A time that a day or a repeat can't take stays in the title, and the day stands, if the time comes right after it or if only marks, numbers, parts of the day and words like "to", "until", "and", "or", "before" and "after" are between them. A repeat has no length, so "Standup every weekday 9:30-9:45" repeats every weekday, titled "Standup 9:30-9:45". "Leave next friday before 5pm" is titled "Leave before 5pm". With other words between them, the time is a separate date, and the last one is used: "Read friday with Ann 5pm" is today at 17:00.
- A date directly after an opening quote or bracket stays text, along with the word before it that says what it's for: "Pay (by friday)" sets nothing. One further inside counts: "Trip (see bob by friday)" has a deadline. `{date}` is still a deadline.
- When a title has several separate dates, only the last one is used and highlighted: an earlier one loses its highlight as soon as a later one is typed, and stays in the title. Dismissing or deleting the last one gives the highlight back to the one before it, which can be dismissed too. Deadlines, prioritize dates and lists work the same way, each among themselves (decided 2026-12-30).
- List and tag names can contain spaces. A menu of matching names opens while typing after `#` or `@`, and picking one fills it in. Without picking, the longest existing name that fits the text is used: "#Home Garage" is the list "Home Garage" if there is one, else "Home". If several have that name, the user picks from the menu; nothing is guessed (see [IDs, not titles](../../design-decisions/ids-not-titles.md); decided 2026-12-30).
- `#`, `@` and `{}` are final, as in Todoist (decided 2026-12-30). `!` is a placeholder until [Reminders](../scheduling/reminders.md) is built.
- A date on its own sets the schedule. The words before it can say which date it is, and leave the title with it, along with an "on" between them (decided 2026-12-30):
  - "start" or "starting" means the schedule, said outright: "Paint fence start on thursday". It counts like any other schedule date, so the last one is used;
  - "by", "due" or "deadline" means a deadline, never the schedule: "Finish report by friday";
  - "prioritize" (or "prioritise") means the prioritize date.
- Before a repeat, "deadline" and "prioritize" are ordinary words, and the repeat counts: "Review deadline every Friday". After "by" or "due", a repeat sets nothing: "Finish report by every Friday" stays whole. When editing a title, "start", "deadline" and "prioritize" that were already in it are ordinary words too.
- A repeat right after "of" stays in the title, as the words before it say which day is meant: "Fix the end of every week" sets nothing. "Pay rent on the 15th of every month" is understood as a whole, and repeats on the 15th.
- "Start" and "prioritize" can also be the task itself, and then stay in the title, with the date after them setting the schedule:
  - as the first word, unless "on" follows: "Start Monday report" keeps "Start" and is scheduled for Monday;
  - after "to", "and" or "or": "Decide what to prioritize next week" keeps "prioritize".
- Of a value typed in the title and one picked with a chip or picker, the last one counts. Typing "tomorrow" after picking Friday changes the date to tomorrow; picking Friday after typing "tomorrow" uses Friday, and "tomorrow" loses its highlight and stays in the title. Tags add up instead (decided 2026-12-30).
- When editing a title, what is recognized is saved together with the title, and one Undo takes back all of it. A `#List` moves the task just as picking the list by hand does, with the same checks, and the same message about who gains or loses access once [Sharing](../app/sharing.md) has it (decided 2026-12-30).
- A setting turns off all recognition in titles, symbols included. It is on by default. Date fields accept typed dates either way (decided 2026-12-30; see [Personalization](../app/personalization.md)).
- Recognized parts are highlighted while typing, before the task is saved.
- Every date field (schedule, deadline, prioritize date, reminders) accepts the same natural-language dates when edited. Only the schedule accepts a recurrence (see [Recurring tasks](../scheduling/recurring-tasks.md)).
- "Next week" is when something starts, or when it must be done by: for the schedule and the prioritize date it's the first day of next week, by the week start setting, and for a deadline it's that week's Friday, as the picker's "End of next week" is. This holds in titles and in date fields, with a time too: "due next week at 5pm" is Friday at 17:00 (decided 2026-12-30).
- A weekday means the next one after today: "thursday" typed on a Thursday is a week later, as today is called "today". With a time that is still to come it's today: "thursday at 5pm", typed on Thursday morning. A date without a year is the next one, today included: "Dec 24" typed on December 24 is that day, whatever the time. Both go by the account's time zone, never the device's.
- Text that isn't recognized stays in the title. Small words that belong to a date go with it: "Dentist on the 5th of May" is titled "Dentist". When the title starts with a recognized part, a comma, colon, semicolon or full stop right after it goes too: "Tomorrow, call Bob" is titled "call Bob".
- A `#List` or `@tag` that doesn't exist is offered as a suggestion to create it. It is only created if the user chooses that; otherwise it stays in the title.
- A new list or tag typed in a title is one word. A longer name can be made with the tag picker, or with New list.
- Clicking a highlighted part dismisses it, leaving that text in the title as typed.
- Backspace in a highlighted part, or right after it, dismisses it first and deletes nothing; the next Backspace deletes a letter. Delete in one, or right before it, does the same. Deleting a selection or a whole word at once deletes straight away.
- Typing in a dismissed word makes it count again: after dismissing "tomorrow", deleting the "w" and typing it back highlights it again. Only deleting from it, or typing elsewhere in the title, doesn't. Words typed after it make it count again only if they go with the date: " 3pm" after a dismissed "tomorrow" does, " Night Lights" after a dismissed "Friday" doesn't.
- Undo and redo bring back dismissed and highlighted parts as they were, except that a typed date or list replaced by a chip or picker stays text.
- Parsing supports English.
- Parsing supports Japanese and other languages (v2).

## Scenarios

### Parse a new task's title

- Given the user has a list "Home" and a tag "phone"
- When the user creates "Call plumber tomorrow at 3pm #Home @phone"
- Then the task is titled "Call plumber", scheduled for tomorrow at 15:00, in "Home", tagged "phone"

### Recurrence in a new task's title

- When the user creates a task titled "Water plants every Monday at 9am"
- Then the task is titled "Water plants" and recurs every Monday at 09:00

### An approximate time after a day

- When the user creates a task titled "Dinner friday around 7pm"
- Then the task is titled "Dinner" and scheduled for Friday at 19:00

### Recurring date in a date field

- Given a task "Water plants"
- When the user types "every Monday at 9am" into its schedule
- Then it recurs every Monday at 09:00

### New list needs confirmation

- Given the user has no list "Garage"
- When the user types "Sweep floor #Garage"
- Then creating the list "Garage" is offered
- And the list is created only if the user chooses it

### Dismiss a recognized part

- When the user types "Read Tomorrow" and clicks the highlighted "Tomorrow"
- Then the task is titled "Read Tomorrow" with no schedule

### The last date in a title counts

- When the user creates "Send Monday report tomorrow"
- Then the task is titled "Send Monday report" and scheduled for tomorrow

### Dismissing the last date brings back the earlier one

- Given the user has typed "Call doctor about Tuesday appointment tomorrow" in a new task's title, and only "tomorrow" is highlighted
- When they click "tomorrow"
- Then only "Tuesday" is highlighted
- And clicking that too leaves the whole title as typed, with no schedule

### The longest matching name is used

- Given the user has the lists "Home" and "Home Garage"
- When the user creates "Sweep floor #Home Garage today" without picking from the menu
- Then the task is titled "Sweep floor", scheduled for today, in "Home Garage"

### Lists with the same title are picked from the menu

- Given the user has two lists "Home"
- When the user types "Sweep floor #Home" without picking from the menu
- Then neither list is chosen, and both are offered

### Type a date while editing a title

- Given a task "Call plumber"
- When the user changes its title to "Call plumber tomorrow"
- Then the task is titled "Call plumber" and scheduled for tomorrow

### Words already in a title are left alone

- Given a task titled "Raed Tomorrow and Tomorrow" with no schedule
- When the user corrects "Raed" to "Read"
- Then the task is titled "Read Tomorrow and Tomorrow" with no schedule

### Lengths and fractions stay in the title

- When the user creates "Book 2 weeks holiday"
- Then the task is titled "Book 2 weeks holiday" with no schedule

### A number before a day stays in the title

- When the user creates "Finish chapter 12 tomorrow at 5pm"
- Then the task is titled "Finish chapter 12" and scheduled for tomorrow at 17:00

### A part of the day stays in the title

- When the user creates "Call mom tomorrow morning"
- Then the task is titled "Call mom morning" and scheduled for tomorrow

### From one time to another

- When the user creates "Meeting from 3pm to 5pm"
- Then the task is titled "Meeting" and scheduled for 15:00 for 2 hours

### A time that a repeat can't take

- When the user creates "Standup every weekday 9:30-9:45"
- Then the task is titled "Standup 9:30-9:45" and recurs every weekday

### Deadline in the title

- When the user creates "File taxes {April 15}"
- Then the task is titled "File taxes" with a deadline of April 15

### Deadline in words

- When the user creates "Finish report by friday"
- Then the task is titled "Finish report" with a deadline of the coming Friday and no schedule

### Deadline with a time

- When the user creates "Submit form due on Saturday at 5pm"
- Then the task is titled "Submit form" with a deadline of the coming Saturday at 17:00 and no schedule

### Start date in words

- When the user creates "Paint fence start on thursday"
- Then the task is titled "Paint fence" and scheduled for the coming Thursday

### Prioritize date in words

- When the user creates "Renew passport prioritize on Friday"
- Then the task is titled "Renew passport" with a prioritize date of the coming Friday and no schedule

### Three dates in one title

- When the user creates "Paint fence start on thursday prioritize on friday deadline next week"
- Then the task is titled "Paint fence", with each date set to what was typed for it, the deadline being the Friday of next week

### Next week starts on its first day, and is due on its Friday

- Given the user's week starts on Monday
- When they type "next week" into a task's schedule, prioritize date and deadline
- Then the schedule and the prioritize date are Monday of next week, and the deadline is its Friday

### A task that begins with "Start"

- When the user creates "Start Monday report"
- Then the task is titled "Start report" and scheduled for the coming Monday

### Picking a date after typing one

- Given the user has typed "Call plumber tomorrow" in a new task's title
- When they pick Friday with the date chip and create the task
- Then the task is titled "Call plumber tomorrow" and scheduled for Friday

### Typing a date after picking one

- Given the user has picked Friday with a new task's date chip
- When they create the task with the title "Call plumber tomorrow"
- Then the task is titled "Call plumber" and scheduled for tomorrow

### Move a task by editing its title

- Given a task "Sweep floor" in "Home", and a list "Garage"
- When the user changes its title to "Sweep floor #Garage"
- Then the task is titled "Sweep floor" and is in "Garage"
- And one Undo takes back both

### Recognition turned off

- Given the setting to recognize details in titles is off
- When the user creates "Call plumber tomorrow #Home"
- Then the task is titled "Call plumber tomorrow #Home", in their default list, with no schedule

### Priority in the title (v2)

- When the user creates "Call plumber p1"
- Then the task is titled "Call plumber" with priority p1
