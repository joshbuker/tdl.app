# Test-driven development

## Context

Attempt #3 got fairly far, but its frontend components and backend logic were hard to decouple, which made unit testing difficult. Attempt #2 was partly abandoned over untested "cowboy code". Across all attempts, features were never written down with their intent, so each rewrite had to rediscover it.

## Decision

Build test-first: write a failing test, make it pass, refactor (red, green, refactor). This applies at two levels:

- **Unit tests** drive the business logic: domain models, validation, task relationships, filtering and sorting. That logic lives in plain, framework-independent code that the UI and API call into, so it can be tested quickly and in isolation.
- **Acceptance tests** drive features. They exercise the whole app end to end, the way a user would.

### Behavior-driven development

The acceptance level follows behavior-driven development (BDD): tests come from a written description of the behavior, not from the code. Every feature is specified in `docs/features/` before it is built:

- its **design intent** (why it exists and what trade-offs are acceptable);
- its **rules**, each backed by unit tests;
- its **scenarios** in Given/When/Then form, each backed by one acceptance test with a matching name.

Scenarios are written in terms of what the user does and sees. That keeps them readable by anyone and stable through refactors.

### Workflow

1. Write or update the feature spec.
2. Write failing acceptance tests for its scenarios.
3. Drive out the implementation with failing unit tests, one rule at a time.
4. Make the acceptance tests pass, then refactor with the suite green.

## Alternatives considered

- **Tests written after implementation**: lets coupling creep in unnoticed, which is what attempt #3 ran into.
- **Unit tests only**: doesn't prove features work end to end.
- **Acceptance tests only**: slow, and failures don't point to the broken rule.
- **TDD without written specs**: tests pin down behavior but not why it exists, so the intent gets lost again between rewrites.

## Consequences

- Behavior changes start with a spec change, so specs and acceptance tests stay in sync.
- Every stack decision must allow domain logic to be separate from UI and transport layers.
- Units are kept small and isolated, and are tested through their public messages; see [Small, isolated objects](small-isolated-objects.md).
- Acceptance tests are plain Vitest tests (domain and API) and Playwright tests (UI), named exactly after the spec's feature and scenario, with the Given/When/Then lines as step labels. Gherkin isn't executed: the specs are read and written by developers and agents, and step definitions tend to grow into duplicated glue (Cucumber's own anti-patterns guide warns of this). A CI script fails on any scenario without a test, any test without a scenario, and any skipped test in an `Implemented` spec. If specs ever need to execute themselves, Gherkin can be generated from the Markdown.
- Playwright runs with four workers (`workers: 4` in `apps/client/playwright.config.ts`). The default, half the cores, was seven on the development machine and oversubscribed it: tests took about 10 s each instead of 6 s, and renderers crashed, for the same total time (about 4.4 minutes). Four workers fit the 30 s test timeout.
- `pnpm typecheck` checks every project from scratch (`tsc -b --force`, about 7 seconds). Without `--force`, a change in one package doesn't recheck the packages that import it, so an error there showed up only in CI.
- `pnpm test:e2e` builds the web app only when it has changed. `apps/client/tools/build-if-changed.ts` hashes the contents of what the build reads (the client's and packages' sources, `public/`, the build's configuration, `pnpm-lock.yaml`, Node's version and any `TDL_*` or `QCLI_*` variable, but no tests or docs), and compares it with the hash stored beside the output, in `apps/client/dist/spa.build.json`. The output is hashed too, so a build made on its own, e.g. with other variables, is noticed. A failed build stores nothing, and CI starts without a stored hash, so it always builds. To force a build, delete that file. Because an unchanged app isn't rebuilt, the build's own type check and lint don't run for a change to tests only: `pnpm typecheck` and `pnpm lint` cover those.
- Vitest runs test files at the same time, but the tests in one file one after another. So the sync conformance tests are split over files, each with its own server and database: the 20 seeds in four files of five, and Catch-up, the longest test, in its own.
- The server tests' Postgres runs with `fsync=off`: the databases are thrown away, so commits needn't wait for the disk.
- While a plan is being built, each task runs only the tests for what it touched, with type checks, lint and unit tests side by side in one command and browser tests on their own afterwards. The full browser and desktop suites run once, after the final review's fixes, since those change code anyway. Slow commands run without wrapping them in `nix-shell` when already inside it (about 6 s each).
- A change to how the sync engine stores or sends operations is also checked with a throwaway script that fails every store write in turn and compares the reopened device with a fresh one. In plan 6, failing one write by hand this way showed data loss that the written tests had missed.
