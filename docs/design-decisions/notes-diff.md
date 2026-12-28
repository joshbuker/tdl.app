# Comparing notes with jsdiff

## Context

[Task history](../features/tasks/task-history.md) opens a notes edit to show which words were added and removed. Notes can be 100,000 characters, so the comparison needs a time limit.

## Decision

Use [`diff`](https://github.com/kpdecker/jsdiff) (jsdiff, BSD-3-Clause), version 9.0.0, chosen by the author on 2026-12-27. It compares by word and has a built-in time limit; past the limit, the old and new text show whole. It is used only through one module, `apps/client/src/display/notes-diff.ts`. From `pnpm stats:packages`, 2026-12-27:

| Package | Licence | Downloads/week | First release | Latest | Releases (1y) | Maintainers | Deps | Vulns (ever) | Stars | Warnings |
|---|---|---|---|---|---|---|---|---|---|---|
| **diff** | BSD-3-Clause | 188,766,159 | 2011-03 | 10.0.1, 2026-12 | 10 | 2 | 0 | 2 | 9,237 | none |
| @jest/diff-sequences | MIT | 47,148,806 | 2025-05 | 30.5.0, 2026-08 | 3 | 5 | 0 | 0 | 45,473 | none |
| fast-diff | Apache-2.0 | 37,743,370 | 2014-10 | 1.3.0, 2023-05 | 0 | 2 | 0 | 0 | 713 | no release in a year |
| diff-match-patch | Apache-2.0 | 13,718,869 | 2013-09 | 1.0.5, 2020-05 | 0 | 2 | 0 | 0 | 268 | no release in a year |
| jsondiffpatch | MIT | 2,632,925 | 2012-07 | 0.7.7, 2026-10 | 3 | 1 | 1 | 2 | 5,354 | none |
| @sanity/diff-match-patch | Apache-2.0 | 1,485,145 | 2022-07 | 3.2.1, 2026-09 | 1 | 2 | 0 | 0 | 7 | none |
| diff-match-patch-es | Apache-2.0 | 383,834 | 2024-02 | 2.0.1, 2026-08 | 2 | 1 | 0 | 0 | 203 | none |
| vscode-diff | MIT | 4,441 | 2018-10 | 3.0.1, 2025-11 | 0 | 1 | 0 | 0 | 66 | no release in a year |
| wikeddiff | CC0-1.0 | 24 | 2023-10 | 1.0.0, 2023-10 | 0 | 1 | 0 | 0 | 0 | barely used |

Both of `diff`'s past vulnerabilities were fixed before 9.0; the latest was in reading patches, which we don't use.

## Alternatives considered

- **Writing it ourselves:** no dependency, but the algorithm, word splitting and time limit would be ours to maintain.
- **The diff-match-patch family and fast-diff:** compare by character, so words would need regrouping, and some are no longer released.
- **@jest/diff-sequences:** only the matching step.

## Consequences

- 9.0.0 rather than 10, which was 5 days old and blocked by the 7-day rule ([Dependency safety](dependency-safety.md)). Move to 10 as an ordinary update.
