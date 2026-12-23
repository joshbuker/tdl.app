# Client search: MiniSearch

## Context

Three features match text on the device, offline: search ([Search tasks](../features/tasks/search-tasks.md)), possible duplicates while typing a new task's title ([Create a task](../features/tasks/create-task.md)), and the command palette. Search must be case-insensitive, tolerate typos ("pant fense" finds "Paint fence"), match anywhere in the title or notes (notes run to 100,000 characters), rank title matches above notes matches, and keep up with typing on a mid-range Android phone with a few thousand tasks. #1 had to turn live search off because it was too slow on mobile. Tasks change live through sync, so whatever holds the search data must update cheaply.

Plan 1b evaluated the candidates on 2026-12-22, per `CLAUDE.md`, with a benchmark of 5,000 synthetic tasks (3 to 5 million characters of notes) typed one key at a time on desktop. Phones are expected to be 5 to 10 times slower.

| Candidate | Licence | Weekly downloads | "pant fense" | Title above notes | ms per keystroke | Updates |
| --- | --- | --- | --- | --- | --- | --- |
| **MiniSearch** (index) | MIT | 7.9M | Pass | Yes | 1.0 | Add, discard, replace: about 0.1 ms |
| FlexSearch 0.8 (index) | Apache-2.0 | 1.3M | Pass, noisy | No (48th) | 0.2 | Yes |
| Orama (index) | Apache-2.0 | 2.0M | Pass, noisy | 3rd of 50 | 2.2 | Yes |
| uFuzzy (scan) | MIT | 677k | Pass (needs latinizing for accents) | 15th of 94 | 1.8 | No index |
| Fuse.js (scan) | Apache-2.0 | 21M | Pass | Yes | 145 to 250 | Yes |
| fuzzysort | MIT | 23M | Fail | – | 23 | No index |
| fuzzy-search | ISC | 364k | Fail | – | 31 | – |
| microfuzz | MIT | 1.7M | Fail | – | 7 | – |
| match-sorter | MIT | 5.1M | Fail | – | 25 | – |
| fast-fuzzy | ISC | 2.2M | Titles only | – | 0.6 | Rebuild |
| @m31coding/fuzzy-search | MIT | 15k | Misses notes | No | 0.1 | Yes |
| lunr | MIT | 9.9M | Not tested (frozen since 2020) | – | – | Rebuild |
| SQLite FTS5 (trigram) | Public domain | – | Fail (no typos) | – | ~0 | Yes |
| Hand-written | Ours | – | Pass | Yes | 28 to 48 | Easy |

None has a known vulnerability.

## Decision

- **MiniSearch** (chosen by the author on 2026-12-22, "fine for now") for search, possible duplicates and the command palette.
- **Settings that passed the tests:** edit distance 0 for words of up to 3 letters, 1 for 4 letters and 2 for 5 or more; prefix matching for the word being typed; every word must match (`AND`); titles boosted 3 times over notes.
- **Version 7.3.0 or later.** It fixes bugs in the index's clean-up after removals, which matters because sync removes and re-adds tasks often. It was released on 2026-12-22, so the 7-day release-age gate holds it until 2026-12-29 (see [Dependency safety](dependency-safety.md)).
- **The search code sits behind our own module,** with tests for the scenarios, so the library can be swapped without touching screens.

## Alternatives considered

- **Fuse.js: the fallback if MiniSearch causes problems** (noted by the author on 2026-12-22). The most used, with good ranking and match positions, but scanning every task on each keystroke took 145 to 250 ms on desktop at 5,000 tasks, too slow on phones without limiting what it scans.
- **uFuzzy:** needs no index and returns match ranges, but ranks loosely across long notes, needs accents latinized, and has had no release since 2025-08. A reasonable choice for the command palette alone.
- **FlexSearch, Orama:** fast, but they returned 50 or more noisy matches for a typo, with the notes match ranked low.
- **fuzzysort, fuzzy-search, microfuzz, match-sorter:** they match letters in order, so they don't tolerate typos.
- **SQLite full-text search (FTS5):** its trigram search finds parts of words but not typos, and the spelling extension isn't built into any of our SQLite builds.
- **Writing our own:** works, but 30 to 50 times slower and more code to own.

## Consequences

- **No match positions:** MiniSearch reports which words matched, not where. A small tested function finds them in the notes, to show the part that matched.
- **Building the index** took about 0.3 s on desktop, so perhaps 1.5 to 3 s on a phone. Build it when the app is idle after the local data loads, in a Web Worker, or save it with `toJSON` and `loadJSON`. Measure memory on a phone.
- **One maintainer.** If MiniSearch stops being maintained, switch to the fallback behind the same module.
