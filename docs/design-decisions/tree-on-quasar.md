# Tree on Quasar's tree

## Context

On the [Tree page](../features/views/tree-view.md) a task has a row for every path to it, so a tree can have far more rows than there are tasks. Rows also come, go and move while the user reads, as other devices and people change tasks. #3 used Quasar's tree and loaded children as branches were opened. Its branches went stale, and its code for expanding a task everywhere fought with the component.

## Decision

Quasar's tree (`QTree`) draws the page, with our own code around it:

- **What the rows are** is worked out in `packages/domain` (`tree.ts`), afresh after every change, and only for the branches that are open. Quasar gets the finished rows and decides nothing about them.
- **Only the rows near the screen are drawn,** with Quasar's `virtual-scroll`.
- **`useDrawnRows.ts` adds what Quasar lacks when it draws only some rows:** it draws rows while the page scrolls, not only once it pauses; keeps the rows on screen in place when others change; and keeps keyboard focus when its row moves, goes or isn't drawn. Which row that is, is worked out in `display/tree-display.ts`, without the browser.
- It relies only on the tree's documented `scrollTo` and on the roles of its elements (`tree`, `treeitem`), not on its internals. Only the styles use one of its class names, for the height of rows.
- **At most 5,000 rows** come from open branches.

## Alternatives considered

- **Quasar's tree with every row drawn:** simpler, but slow. With 3,000 rows, folding 1,000 of them took about 0.4 s and unfolding them about 1 s, against about 0.06 s for either.
- **Children loaded when a branch is opened,** as in #3: what is loaded goes stale when tasks change.
- **Our own tree component:** full control, but the arrow keys, roles and connector lines would be ours to build and keep accessible.

## Consequences

- `useDrawnRows.ts` depends on when Quasar draws rows, and moves the page and focus (read in 2.37). An update of Quasar can break that without an error, so run the browser tests of the tree (`tree.test.ts`) with every update.
- They run in Chromium only. Safari and Firefox haven't been tried.
- If Quasar comes to draw rows while scrolling and keep focus itself, remove our part.
