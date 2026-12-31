# Filtering and sorting

Status: Specified
Release: v1
Related: [Dependency graph with dates](../../design-decisions/dependency-graph-with-dates.md), [Pages and presets](../../design-decisions/pages-and-presets.md)

## Summary

Every page shows the same tasks through a chosen filter and sort. The user picks a preset (All Tasks, Inbox, Today, Upcoming, a list, or one they saved) or combines filters and sorts.

## Design intent

From #3's design notes: views are "modeled based on a presentation layer", using "filters/setting toggles for manipulating the data". Filtering and sorting should be modular and combinable, "using lower ranked sorting options as the tiebreaker for higher sorting options. Similar to Airtable." Planned presets were Inbox, Today, Upcoming, Agenda and By list. Planned sorts were by date, by priority and by name. Only some were built.

#3 also had an Agenda page answering "if I work top to bottom, what order makes sense?": prerequisites first, then the task blocking the most work, then the earliest deadline. Every part of it is now an ordinary sort, so it needs no page or preset of its own. The one part a field sort can't express is "prerequisites come first", which is why dependency order is a sort option.

When tasks from several lists are shown together, each one shows its list, so the user can tell them apart without grouping by list. This follows Todoist, which shows each task's project on the task itself in views that span projects. #2's task rows had a list chip in the code, but it was commented out, and only tag chips were shown. #3's task rows showed only a count of incomplete postrequisites.

## Rules

- Pages are List, Tree, Graph and Calendar, plus Focus and Board in v2 (see [Focus](focus.md) and [Board view](board-view.md)). Any preset can be used with any page.
- When the tasks shown span several lists, each task shows its list (icon and name) as a chip, on every page.
- Presets:
  - **All Tasks**: every task.
  - **Inbox**: the user's default list, where new tasks land (see [Lists](../organization/lists.md)).
  - **Today**: incomplete tasks scheduled for today or earlier, plus incomplete tasks flagged as high priority (see [Prioritize date](../scheduling/prioritize-date.md)), plus incomplete tasks whose effective deadline (their own or one implied by the tasks they block) is today or has passed (see [Deadlines](../scheduling/deadlines.md)). Other unscheduled tasks are not included. A task scheduled for an earlier day shows that date. Blocked tasks are hidden, so a task appears once it is next up (see [Next up](../dependencies/next-up.md)).
  - **Upcoming**: tasks scheduled after today, in date order, plus unscheduled tasks whose own deadline is after today, under that date and marked as a deadline. Implied deadlines aren't listed, as on the calendar (see [Calendar view](calendar-view.md)): they would flood it, and are shown on each task and in Today instead.
  - **Shared with me**: tasks shared with the user directly, whose lists they can't see (see [Sharing](../app/sharing.md)).
  - One preset per list.
  - One preset per tag.
- Each preset remembers the page last used with it, its sorts, and any filters the user added to it, stored with the other settings (see [Personalization](../app/personalization.md)). A preset that differs from its defaults says so where it's shown ("Changed · Reset") and in navigation, and one tap resets it.
- Quick filters narrow any preset in one tap, without leaving it: e.g. in the @phone tag's preset, only tasks in one list, or with a deadline. The common ones (list, deadline, next up, and priority (v2)) are always offered; the rest are one step further. The list filter isn't offered on Inbox, a list's own page or Shared with me, where it has nothing to choose.
- There are two kinds of filter (decided 2026-12-29):
  - **Quick filters** are simple: a tap turns one on or off, at most with a small choice, such as several lists, or any, all or none of the tags.
  - The **advanced filter** builds nested conditions, as Airtable does: conditions and groups of conditions, each group matching all or any of what it holds. It can also be used to build a new preset.
  - Opening the advanced filter while quick filters are on turns them into its first conditions, and it takes over from them, so there is only ever one filter to read.
  - In the advanced filter (decided 2026-12-29):
    - Groups go two levels deep inside the outermost one: a group can hold groups, and those hold only conditions. What is stored, and the code that reads it, works for any depth, as more levels are likely later.
    - Every field a task has can be a condition, with "is not", "is empty", and before or after a date, besides everything the quick filters offer.
    - "Is not", "doesn't contain" and "none of" match tasks without the value too, as in Airtable; before, after, at most and at least don't (decided 2026-12-30).
    - Next up is a condition like the others, so it can sit in an "any" group.
    - While it is on, the row shows one chip for it, and no quick filters. They come back, empty, when it is removed: it never turns back into chips by itself.
    - A new task takes the list and tags every match must have, and nothing from an "any" group or an "is not" condition.
  - The switch between All and Any stays on the row of quick filters, for combining them without the advanced filter.
- The user can save any combination of filters and sorts as a named preset of their own, shown alongside the built-in ones. Saved presets can be renamed, reordered and deleted. Deleting one removes it for good, with no history.
  - A saved preset shows the tasks of the preset it was made from, narrowed by its filters. What was saved is its default: changing a filter or sort on it shows "Changed", Reset goes back to what was saved, and Save keeps the change, at once, with Undo (decided 2026-12-30).
  - A new one can also be made from nothing: a name, the preset it takes its tasks from, and the advanced filter's builder. Nothing is stored until it is created. The presets offered don't include saved ones: Save as new filter copies one of those (decided 2026-12-30).
  - Saving one from a changed preset puts that preset back to its defaults, and one Undo takes back both (decided 2026-12-30).
- Filters combine (e.g. a list and a tag at the same time). A switch on the row of quick filters says how: **All** (and, the default), so a task must match every filter, or **Any** (or), so matching one is enough (decided 2026-12-29, as in Airtable). Either way they only narrow the preset, and Next up and the toggles for completed and later tasks always apply: they aren't among the filters the switch combines.
- The Tags filter has a switch of its own: Any, All or None of the ticked tags, or "No tags" (see [Tags](../organization/tags.md); #1 had all or any, and "No Tags").
- The List filter can hold several lists, and shows the tasks in any of them (decided 2026-12-29).
- Tasks can be filtered by status (v2, see [Statuses](../organization/statuses.md)).
- Tasks can be filtered by how long they take, e.g. "fits in 15 minutes" shows tasks with a duration of 15 minutes or less. Tasks without a duration don't match (see [Schedule](../scheduling/schedule.md)). The filter offers fixed lengths, and a box to type any other (decided 2026-12-29).
- Tasks can be filtered by assignee (including "assigned to me") and by participant (see [Assignment](../organization/assignment.md)).
- Sorts combine, with each later sort breaking ties in the ones before it.
- Tasks can be sorted by their own fields (e.g. title, schedule, deadline, prioritize date, completion time, creation time) and by computed fields:
  - **Blocks directly**: how many incomplete tasks wait on it directly through hard links, as #3's Agenda sorted.
  - **Blocks in total**: how many incomplete tasks it blocks through hard links, directly or through other tasks. On its own this favours tasks with long chains behind them, so it is best combined with other sorts.
  - **Effective deadline**: the earlier of its deadline and its implied deadline (see [Deadlines](../scheduling/deadlines.md)).
  - **High priority**: whether its [prioritize date](../scheduling/prioritize-date.md) has passed.
- **Dependency order** is a sort in which a task never comes before its incomplete prerequisites, hard or soft (see [Soft dependencies](../dependencies/soft-dependencies.md)). Among tasks whose prerequisites are already placed, the sorts after it decide the order. A prerequisite the page doesn't show still counts for what is behind it. Sorts placed before dependency order win over it: it then orders only the tasks they leave equal.
- Each sort can be turned round (e.g. latest first), except dependency order. A task without the value sorted by comes last either way.
- Tasks that are equal by every sort stay in the order the page has without sorts: as they were added, by time within a day of Upcoming, and completed tasks on Today by when they were completed. Completed tasks, where shown, come after the incomplete ones, whatever the sort.
- Today starts sorted by the most urgent: high priority first, then the earliest effective deadline, then the task blocking the most in total (decided 2026-12-29). Every other preset starts in the order its tasks were added.
- Upcoming keeps its days in date order, and sorts order the tasks within each day; without one, those with a time come first (decided 2026-12-29).
- Completed tasks can be shown or hidden. On Today, showing them adds the tasks completed today, crossed out, since Today otherwise matches only incomplete tasks.
- The **Next up** quick filter hides blocked tasks (see [Next up](../dependencies/next-up.md)), except on Tree, which folds them under what they wait on (see [Tree view](tree-view.md)). It is the only control for them (decided 2026-12-29). Today starts with it on, every other preset with it off. Completed tasks have their own toggle, so with both on, completed tasks show beside the next-up ones.
- The **Deadline** quick filter offers Overdue, Today, Next 7 days, Any deadline and No deadline. It goes by the effective deadline, so implied deadlines count, as they do in Today (decided 2026-12-29). Today and Next 7 days include overdue tasks, so none is missed by accident: they are to be done now or rescheduled (decided 2026-12-29).
- A task created while quick filters are on starts with the list and tags they ask for, where that is clear: a single list, or tags that must all match. They show in the create dialog and can be removed there. If the new task still doesn't match, its notice says that a filter hides it (decided 2026-12-29).
- Tasks scheduled after today can be shown or hidden, so a future schedule doubles as deferring a task: with them hidden, a task stays out of a list until its scheduled day, then appears there and in Today. They are shown by default, and each preset remembers the choice. Today doesn't offer this toggle, since everything it shows is scheduled or due by today; Upcoming covers what comes later.

Plan 8 of the [v1 build order](../../superpowers/specs/2026-12-15-v1-build-order-design.md) built the quick filters, plan 9 the sorts, and plan 10 the advanced filter and saved presets. Still to come, so this spec stays Specified until then: the assignee and participant filters (plan 18).

## Scenarios

### Combine a list and a tag

- Given tasks in several lists and tags
- When the user selects the list "Home" and the tag @Weekend
- Then only tasks in "Home" tagged @Weekend are shown

### Match any of the filters

- Given "Mow lawn" is in "Home" with no deadline, "Send invoice" is in "Work" and due today, and "Write report" is in "Work" with no deadline
- When the user filters All Tasks by the list "Home" and the deadline Today, and switches the filters to "Any"
- Then "Mow lawn" and "Send invoice" are shown
- And "Write report" is not shown

### Nest conditions in the advanced filter

- Given "Mow lawn" is in "Home" and due today, "Call plumber" is in "Home" and tagged @Phone, "Paint fence" is in "Home" with no deadline or tags, and "Send invoice" is in "Work" and due today
- When the user builds an advanced filter: the list is "Home", and any of: due today, or tagged @Phone
- Then "Mow lawn" and "Call plumber" are shown
- And "Paint fence" and "Send invoice" are not shown

### Build a preset with the advanced filter

- When the user makes a new preset "Quick calls" with the advanced filter: tagged @Phone, and fits in 15 minutes
- Then "Quick calls" appears among their presets, and shows only the tasks that match

### Quick filters become conditions

- Given the user has filtered All Tasks by the list "Home" and the deadline Today
- When they open the advanced filter
- Then it starts with those two as its conditions
- And the same tasks are shown

### Removing the advanced filter

- Given the user has turned the quick filters "Home" and Next up into an advanced filter
- When they remove it
- Then the quick filters are back, all of them off

### Is not

- Given "Mow lawn" is in "Home", and "Send invoice" is in "Work"
- When the user builds an advanced filter: the list is not "Work"
- Then "Mow lawn" is shown, and "Send invoice" is not

### A new task takes what every match must have

- Given the user has built an advanced filter: the list is "Home", and any of: due today, or tagged @Phone
- When they create "Buy paint"
- Then it is in "Home", with no tags

### Filter by several lists

- Given tasks in "Home", "Garden" and "Work"
- When the user filters All Tasks by the lists "Home" and "Garden"
- Then only the tasks in "Home" and "Garden" are shown

### Any never brings back blocked tasks

- Given "Paint fence" in "Home" is scheduled for today and waits on its incomplete prerequisite "Buy paint"
- When the user filters Today by the list "Home" and the deadline Today, and switches the filters to "Any"
- Then "Paint fence" is not shown

### Reset a changed preset

- Given the user has filtered All Tasks by the list "Home" and shows completed tasks there
- When they choose Reset
- Then All Tasks shows the tasks of every list again, and hides completed tasks
- And it no longer says it is changed

### Today shows missed plans

- Given "Call plumber" was scheduled for yesterday and is incomplete
- And "Buy milk" has no schedule
- When the user selects Today
- Then "Call plumber" is shown, noting yesterday's date
- And "Buy milk" is not shown

### Today shows tasks due today or overdue

- Given "Renew insurance" has no schedule and a deadline of today
- And "File taxes" has no schedule and a deadline of yesterday
- And "Book flights" has no schedule and a deadline of next week
- When the user selects Today
- Then "Renew insurance" and "File taxes" are shown, and "File taxes" is marked overdue
- And "Book flights" is not shown

### Today shows prerequisites of a task due today

- Given "Buy paint" has no schedule or deadline and is a prerequisite of "Paint fence", due today
- When the user selects Today
- Then "Buy paint" is shown, with an implied deadline of today
- And "Paint fence" is not shown, since it is blocked

### Today hides blocked tasks

- Given "Paint fence" is scheduled for today
- And its prerequisite "Buy paint" is incomplete
- When the user selects Today
- Then "Paint fence" is not shown
- And once "Buy paint" is completed, "Paint fence" is shown in Today

### Fits in the time available

- Given "Call plumber" takes 10 minutes, "Write report" takes 2 hours, and "Buy milk" has no duration
- When the user filters for tasks that fit in 15 minutes
- Then only "Call plumber" is shown

### Save a preset

- Given the user has filtered for the tag @Errands and sorted by deadline
- When the user saves this as "Errands by deadline"
- Then "Errands by deadline" appears among their presets and shows the same tasks in the same order

### Reset a saved preset to what was saved

- Given the user's preset "Errands by deadline" filters for the tag @Errands
- When they filter it for the list "Home" too, and reset it
- Then it shows every task tagged @Errands again

### Save changes to a saved preset

- Given the user has filtered their preset "Errands by deadline" for the list "Home" too
- When they save it
- Then it no longer says "Changed", and shows the same tasks on their other devices

### Rename and reorder saved presets

- Given the user saved "Errands by deadline", then "Quick calls"
- When they rename "Quick calls" to "Calls" and move it up
- Then their presets are "Calls", then "Errands by deadline"

### Dependency order puts prerequisites first

- Given "A" before "B", and an unrelated task "C"
- When the user sorts by dependency order, then by title descending
- Then "A" appears before "B"

### Most-blocking first

- Given next-up tasks "A" blocking 3 tasks and "C" blocking none
- When the user sorts by dependency order, then by blocks
- Then "A" appears before "C"

### Tiebreak sorting

- Given two tasks with the same deadline and different titles
- When sorted by deadline, then by title
- Then the two are shown in title order

### Tasks without a date come last

- Given "Book flights" is due next week, "File taxes" is due tomorrow, and "Mow lawn" has no deadline
- When the user sorts All Tasks by deadline
- Then the order is "File taxes", "Book flights", "Mow lawn"
- And with the latest first, it is "Book flights", "File taxes", "Mow lawn"

### Today starts with the most urgent

- Given "Call plumber" is scheduled for today, "Renew insurance" is due today, "Renew passport" has a prioritize date of yesterday, and "Buy paint" is scheduled for today and blocks "Paint fence"
- When the user selects Today
- Then the order is "Renew passport", "Renew insurance", "Buy paint", "Call plumber"

### Sorts order each day of Upcoming

- Given "Write report" is scheduled for tomorrow at 9:00, "Buy milk" for tomorrow, and "Answer mail" for the day after
- When the user sorts Upcoming by title
- Then tomorrow shows "Buy milk", then "Write report"
- And "Answer mail" is still shown under the day after

### Each preset remembers its sorts

- Given the user has sorted All Tasks by title
- When they select Inbox, then All Tasks again
- Then All Tasks is sorted by title, and Inbox is not

### Upcoming shows later tasks in date order

- Given "Pay rent" is scheduled for today, "Call plumber" for next Friday, and "Buy milk" for tomorrow
- When the user selects Upcoming
- Then "Buy milk" is shown, then "Call plumber"
- And "Pay rent" is not shown

### Upcoming shows deadlines

- Given "Book flights" has no schedule and a deadline of next Friday, and "Call plumber" is scheduled for next Friday
- When the user selects Upcoming
- Then both are shown under next Friday, and "Book flights" is marked as a deadline

### Inbox shows the default list

- Given "Buy milk" is in the user's default list, and "Paint fence" is in "House"
- When the user selects Inbox
- Then only "Buy milk" is shown

### Shared with me

- Given "bob" shared "Paint fence" directly with "alice", and she can't see its list "House"
- When she selects Shared with me
- Then "Paint fence" is shown, without its list

### Assigned to me

- Given "Paint fence" is assigned to "alice" and "Mow lawn" to "bob"
- When "alice" filters for tasks assigned to her
- Then only "Paint fence" is shown

### Filter by participant

- Given "carol" is a participant on "Paint fence" and not on "Mow lawn"
- When the user filters for tasks "carol" participates in
- Then only "Paint fence" is shown

### Tasks show their list across lists

- Given "Buy milk" is in "Groceries" and "Paint fence" is in "House"
- When the user selects All Tasks
- Then each task shows its list's icon and name

### Presets work on every page

- Given "Call plumber" is scheduled for today and "Write report" for next week
- When the user selects Today on the Tree page
- Then the tree shows "Call plumber" and not "Write report"

### Delete a saved preset

- Given the user saved a preset "Errands by deadline"
- When they delete it
- Then it no longer appears among their presets

### Hide completed tasks

- Given "Buy milk" is completed
- When the user hides completed tasks
- Then "Buy milk" is not shown

### Hide tasks scheduled later

- Given "Renew passport" in "Admin" is scheduled for next Monday, and "File receipts" in "Admin" has no schedule
- When the user selects "Admin" and hides tasks scheduled later
- Then only "File receipts" is shown
- And on next Monday, "Renew passport" is shown in "Admin" and in Today

### Today shows tasks completed today

- Given "Call plumber" was completed today and "Buy milk" was completed yesterday
- When the user selects Today and shows completed tasks
- Then "Call plumber" is shown, crossed out
- And "Buy milk" is not shown

### Today doesn't offer hiding tasks scheduled later

- When the user selects Today
- Then the toggle for tasks scheduled later is not offered

### Show only next-up tasks

- Given "Paint fence" waits on its incomplete prerequisite "Buy paint"
- When the user selects All Tasks and turns on Next up
- Then "Paint fence" is not shown, and "Buy paint" is

### Filter by deadline counts implied deadlines

- Given "Buy paint" has no deadline and is a prerequisite of "Paint fence", due in 3 days
- And "Book flights" is due in 3 weeks, and "Mow lawn" has no deadline
- When the user filters All Tasks for deadlines in the next 7 days
- Then "Buy paint" and "Paint fence" are shown
- And "Book flights" and "Mow lawn" are not shown

### Due today includes overdue tasks

- Given "File taxes" was due yesterday, "Renew insurance" is due today, and "Book flights" tomorrow
- When the user filters All Tasks for deadlines today
- Then "File taxes" and "Renew insurance" are shown
- And "Book flights" is not shown

### Next 7 days includes overdue tasks

- Given "File taxes" was due yesterday, "Renew insurance" is due in 7 days, and "Book flights" in 8 days
- When the user filters All Tasks for deadlines in the next 7 days
- Then "File taxes" and "Renew insurance" are shown
- And "Book flights" is not shown

### A new task takes the list and tags filtered for

- Given the user is viewing the tag @Phone, filtered to the list "Home"
- When they create "Call plumber"
- Then it is in "Home", tagged @Phone, and shown on the page

### A new task hidden by a filter says so

- Given the user has filtered All Tasks for overdue tasks
- When they create "Buy milk"
- Then its notice says that a filter hides it
