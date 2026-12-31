# Prioritize date

Status: Implemented
Release: v1
Related: [Deadlines](deadlines.md), [Schedule](schedule.md)

## Summary

A task can have a prioritize date. Once it passes, the task is flagged as high priority.

## Design intent

From #2, where a task showed a "high priority" icon once its prioritize date passed. It marks the point where a task should start getting attention, which can be well before its deadline and independent of when it's scheduled.

## Rules

- Dates and times work as in [Schedule](schedule.md): a date alone is a calendar date, and a time records its time zone (see [Floating dates, zoned times](../../design-decisions/floating-dates-zoned-times.md)).
- Its picker's quick choices are today, tomorrow, next week (its first day, by the week start setting) and none. A deadline's has the end of next week instead, its Friday: a prioritize date is when to start giving the task attention, not when it must be done (decided 2026-12-30).
- A task's implied prioritize date is the earliest effective prioritize date among the incomplete tasks it blocks through hard links, directly or through other tasks, since those tasks can't move until it is done. It is computed from the graph, not stored.
- A task's effective prioritize date is the earlier of its own prioritize date and its implied one.
- An incomplete task whose effective prioritize date has passed is flagged as high priority. A prioritize date without a time passes at the start of that day in the viewer's time zone, so the task is flagged on the day itself; one with a time passes at that time.
- Tasks can be sorted by whether they are flagged (see [Filtering and sorting](../views/filtering-and-sorting.md)).
- The Today preset includes flagged tasks even when they aren't scheduled for today, since the flag means the task should be getting attention now.

## Scenarios

### Flag after the prioritize date

- Given an incomplete task with a prioritize date of yesterday
- Then it is flagged as high priority

### Flagged on the day itself

- Given an incomplete task with a prioritize date of today and no time
- Then it is flagged as high priority

### Prioritize date passes to prerequisites

- Given "A" is a prerequisite of "B", and "B" has a prioritize date of yesterday
- Then "A" is flagged as high priority

### Flagged task shows in Today

- Given "Renew passport" has no schedule and a prioritize date of yesterday
- When the user selects Today
- Then "Renew passport" is shown, flagged as high priority
