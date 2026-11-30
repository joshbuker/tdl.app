# Accessibility: WCAG 2.2 AA

## Context

Attempts #1 to #3 had no accessibility target and no checks. WCAG 2.2 (a W3C Recommendation since October 2023) is the current web accessibility standard, and level AA is the usual target. Quasar's components handle much of it, but TDL App's custom views (graph, board, calendar) and dragging interactions don't come accessible for free. Findings are in [UI and UX research](../ui-ux-research.md).

## Decision

TDL App meets **WCAG 2.2 level AA** on every platform (web, Android, desktop), plus:

- **Touch targets of at least 44×44 px on phones** (the AAA size), not just AA's 24×24.
- **Every drag has a non-dragging alternative** (a tap, button or menu), e.g. reordering, moving cards on the board, scheduling on the calendar and linking in the graph.
- **Everything works by keyboard**, with a visible focus indicator that sticky bars never hide.
- **Automated checks in CI:** the Playwright acceptance tests run axe on each page they visit, and a violation fails the build.

## Alternatives considered

- **AA only where Quasar gives it for free, checked by hand before launch:** less work now, but custom views would drift and nothing would catch regressions.
- **No formal target,** as in #1 to #3: accessibility retrofitted later touches every screen, like translations (see [Translations from day one](translations-from-day-one.md)).

## Consequences

- Specs for dragging features must name their non-dragging alternative.
- axe catches only part of WCAG; screen-reader and keyboard walk-throughs are still needed for custom views before launch.
- The thin slice's pages need an axe pass when this is first wired into the tests.
