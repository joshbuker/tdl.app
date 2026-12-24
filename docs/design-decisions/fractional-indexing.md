# Fractional indexing for shared order

## Context

Subtasks are records of their own, so concurrent edits to different subtasks are all kept (see [Subtasks](../features/tasks/subtasks.md)). Their order is shared by everyone who can see the task, and two people may add or move subtasks at the same time, offline. Storing the order as one list of IDs on the task would let one person's change overwrite the other's. List order doesn't have this problem, because it's a per-user setting (see [Synced settings](synced-settings.md)).

## Decision

Each subtask stores its own `position`: a short string key, and subtasks sort by key, then by ID. Moving or adding a subtask gives only that subtask a new key, generated between its neighbours' keys, so concurrent moves of different subtasks both survive, and the same subtask moved twice keeps the later move (last writer wins on its `position` field).

Keys come from [`fractional-indexing`](https://github.com/rocicorp/fractional-indexing) (Rocicorp, CC0-1.0, no dependencies, no install scripts), chosen by the author on 2026-12-24 from this comparison (`pnpm stats:packages`, 2026-12-24):

| Package | Licence | Downloads/week | First release | Latest | Releases (1y) | Maintainers | Deps | Vulns | Stars | Warnings |
|---|---|---|---|---|---|---|---|---|---|---|
| **fractional-indexing** | CC0 | 6,676,719 | 2020-11 | 4.0.0, 2026-06 | 3 | 7 | 0 | 0 | 607 | none |
| jittered-fractional-indexing | CC0 | 258,320 | 2025-07 | 1.0.1, 2026-02 | 1 | 1 | 1 | 0 | 42 | none |
| fractional-indexing-jittered | CC0 | 155,648 | 2023-11 | 1.1.0, 2026-09 | 1 | 1 | 0 | 0 | 47 | none |
| lexorank | MIT | 322,123 | 2019-07 | 1.0.5, 2022-08 | 0 | 1 | 0 | 0 | 245 | no release in a year |
| position-strings | MIT | 202,678 | 2023-03 | 2.0.1, 2023-04 | 0 | 1 | 1 | 0 | 49 | no release in a year |
| fractional-index | MIT | 17,056 | 2021-01 | 1.0.0, 2021-01 | 0 | 1 | 0 | 0 | ? | no release in a year |
| fraci | MIT | 2,561 | 2025-01 | 0.19.0, 2026-08 | 1 | 1 | 0 | 0 | 7 | pre-1.0, little used |
| fractional-keys | MIT | 37 | 2026-04 | 0.1.1 | 2 | 1 | 0 | 0 | 0 | barely used, under a year old |

Two devices adding a subtask at the same place at the same moment get equal keys. The ID tie-break keeps the order the same everywhere, and before generating a key between two equal neighbours, our wrapper in the domain gives a fresh key to one of them first, as an ordinary change.

## Alternatives considered

- **One ordered list of IDs on the task:** concurrent adds or moves overwrite each other.
- **The jittered variants** (`jittered-fractional-indexing`, `fractional-indexing-jittered`): random jitter makes equal keys rarer, but each has one maintainer and far fewer users, and the ID tie-break already makes equal keys harmless.
- **LexoRank and position-strings:** no release in over a year.
- **Writing it ourselves:** about 100 lines, but the leading library is public domain, dependency-free and very widely used.

## Consequences

- Keys grow slowly when items are repeatedly inserted at the same spot; subtask lists are short, so no rebalancing is planned.
- Other shared orders added later (e.g. tasks within a list, if that ever becomes shared) should use the same wrapper.
