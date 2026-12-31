# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository state

TDL App (https://tdl.app) is a todo/task-management app, now on **attempt #4**. It's TypeScript everywhere, and is being built feature by feature in the order set by `docs/superpowers/specs/2026-12-15-v1-build-order-design.md`. `docs/open-items.md`, "Next steps", says which plans are done and what's next. Develop inside `nix-shell` (see `docs/design-decisions/nix-dev-shell.md`), and install nothing globally. `docs/developing.md` covers setup and the commands that check everything.

Code:

- `packages/domain`: business rules, with no framework or I/O.
- `packages/sync`: the sync engine, shared by the client and server.
- `packages/device-store`: the device's SQLite storage.
- `packages/app-core`: the app's logic between those packages and the UI.
- `apps/client`: the Quasar (Vue) app for web, Android (`src-capacitor/`) and desktop (`src-electron/`).
- `apps/server`: the Fastify server, on Postgres.
- `tools/`: the scenario, licence and package-statistics checks.

Docs and reference:

- `docs/features/`: one spec per feature. This is the source of truth for behavior.
- `docs/design-decisions/`: one evergreen record per decision.
- `docs/open-items.md`: cross-cutting open questions, next steps and stack constraints. Check it at the start of a session.
- `docs/superpowers/specs/` and `docs/superpowers/plans/`: designs, wireframes and implementation plans for larger pieces of work.
- `docs/lessons-from-previous-attempts.md`: bugs and pitfalls from attempts #1 to #3 to avoid.
- `historical-versions/`: the three previous attempts, imported with `git subtree`. This is **read-only reference**; don't modify it unless asked.

## Workflow

When the user opens a session with "let's continue", do what the **Now** line at the top of `docs/open-items.md`, "Next steps", says, without asking what to work on. It's the go-ahead for that work. Keep that line current: update it whenever a piece of work is finished or paused.

Follow `docs/design-decisions/test-driven-development.md`:

1. Write or update the spec in `docs/features/` first (template in its README). Don't implement behavior that no spec describes.
2. Write a failing acceptance test per scenario, with the test name matching the scenario name.
3. Drive out business logic with failing unit tests. Keep that logic in framework-independent modules, not in UI components or request handlers.
4. Mark the spec `Implemented` when all of its scenarios pass.

When a change makes or reverses a significant choice, update `docs/design-decisions/` in the same change (format in its README). Check there before changing an established pattern.

Specs and decision records are evergreen: edit them in place, delete them when they no longer apply, and rely on Git for history.

When resolving open questions with the user, ask in small batches of multiple-choice questions, each with a recommendation and what earlier attempts did. Apply answers to the docs after each batch. If an answer defers a choice, record it as an open question listing every option.

- **Asking:**
  - Explain any jargon in plain terms before asking about it.
  - Word "keep" vs "defer" questions so the direction is unmistakable.
  - Don't re-ask a question the user has already answered. If a clear directive has a tricky consequence, apply the directive and record the consequence as an open question listing the options.
- **Answers:**
  - Read free-text answers carefully: they often defer a choice, refine an option, or add a requirement.
  - When gathering ideas from a source, capture all of them in the docs before triaging any.
  - Commit at natural checkpoints, so nothing is lost between sessions.

When planning and building a larger piece of work:

- **Before asking about a plan:** search all of `docs/features/` and `docs/design-decisions/` for its topic, not only the specs the build order lists for it. Check each question against what they already settle.
- **Before a plan's first task:** have a fresh, read-only reviewer check the plan against the current code and installed libraries. Verify the blockers it finds, fold every finding into the plan, then have the revision reviewed again.
- **Agents:** never run them on Fable unless the user asks, because it costs extra and its warning prompt can stall unattended work. Name another model explicitly, and use Opus for final reviews.
- **Commits:** name the files to commit, and have subagents do the same. Never use `git add -A`, which once committed a 1 GB core dump.
- **Merging a finished plan:** when the final review of a plan's branch is clean and all checks pass, including `pnpm check:audit`, merge that branch into local `main` without asking. Then remove that one local branch with `git branch -d`, which refuses if anything on it is unmerged.
  - This covers only the branch created for the plan being worked on. It isn't permission to merge or delete any other branch, or to delete worktrees, files or anything on GitHub.
  - Ask first if the merge conflicts, if `git branch -d` refuses (never force it with `-D`), or if it's unclear whether a branch counts.
  - Don't push unless the user asks for that push.
- **CI:** check it with `gh run list` at the start of a session and after each push, and report any failure.
- **Long background jobs** (downloads, builds, the emulator): a "finished" notice never comes from a job that's stuck, so watch for silence too. An Android SDK download once sat dead for an hour and a half this way.
  - Write the job's output to a log file as it runs, never through `tail` or another filter that hides it until the end.
  - Start a second background command that exits when the job ends or its log has been quiet for 5 minutes, for example `while kill -0 $PID 2>/dev/null; do [ $(($(date +%s) - $(stat -c %Y "$LOG"))) -ge 300 ] && { echo STALLED; exit 1; }; sleep 15; done`.
  - When it reports a stall, check whether the job is really stuck (some steps are just quiet). If it is, stop it, restart it and tell the user. If it isn't, start the watcher again.

When designing or building screens:

- Use a dark theme for mock-ups, wireframes and other visual examples, unless asked for light. This doesn't decide the app's default theme.
- Show every screen and state for desktop or tablet and for phones, side by side. Design the phone version properly: thumb reach, limited height, and the on-screen keyboard wherever there's typing.
- Before calling UI work done, compare headless screenshots of the real screens with the approved wireframes in `docs/superpowers/specs/wireframes/`. Give implementers and reviewers those wireframes as binding for layout. Show the user pictures instead of describing layout in words.

When evaluating libraries, tools or services:

- Research the current state fresh: look for the latest and best-regarded options, rather than anchoring on names already mentioned. Consider categories beyond the obvious one (e.g. graph and document databases, not just SQL).
- Find candidates in more than one place. Use at least two differently worded web searches, the package registry's own search (e.g. `npm search`), and the alternatives that official docs or curated lists name. One search's results are never the whole field.
- Check every candidate the same way:
  - **Licence:** rule out anything that fails the licence rules in `docs/design-decisions/licence-and-pricing.md`.
  - **Adoption:** weekly downloads, dependent packages, GitHub stars and contributors.
  - **Maintenance and stability:** first and latest release dates, how often it releases, whether it's past 1.0, open issues and whether they get answers, archived or deprecated status, support for the versions we use, and how many people maintain it. A mature library can be quiet without being unmaintained; unanswered issues and stale support for current platforms are the warning signs.
  - **Security:** known vulnerabilities (GitHub advisories, OSV), install scripts and native code, how many dependencies it pulls in, and signs of a sketchy package: very new with few users, a name close to a popular package, a recent change of owner, or code that's minified or obfuscated for no reason. For anything that handles secrets, authentication or encryption, read how it does it.
- Avoid options that are barely used (roughly under 1,000 weekly downloads, or under a year old), unmaintained, or sketchy, even when they otherwise fit. If nothing better exists, say so and name the risk.
- Show every candidate side by side in one table before recommending. Anything named as the choice or as an alternative, in conversation or in the docs, comes from that table. For npm packages, `pnpm stats:packages <package>...` prints it, with warnings (see `docs/design-decisions/dependency-safety.md`).
- Don't install or run a package that hasn't been chosen yet on the user's machine, even in a scratch folder or with `--ignore-scripts`. Evaluate from registry data, advisories and source code. If only running it would answer a question, ask first and say where it would run (e.g. a container or VM).

## Historical versions

Timeline and reasons for each rewrite are in `historical-versions/README.md`:

- **#1:** `rails.legacy.tdl.app`, a Rails monolith with inline Vue. It was web-only.
- **#2:** `historical-api.tdl.app` + `historical-web.tdl.app` (Rails API + Quasar v1).
- **#3:** `api.tdl.app` + `web.tdl.app` (Rails API + Quasar v2). Frontend and backend logic were hard to decouple for unit testing.

Attempt #3 is the most useful reference:

- **`api.tdl.app`** (Rails, Postgres, Ruby 3):
  - Domain models are in `app/models/`. Tasks form a dependency graph, and its rules (acyclic, non-redundant, same-user, and so on) live in `app/validators/`.
  - Authorization uses Pundit policies in `app/policies/`.
  - OpenAPI docs come from rswag, and tests are in RSpec.
- **`web.tdl.app`** (Quasar v2, Vue 3, TypeScript):
  - State lives in Pinia/pinia-orm stores under `src/stores/`, one per resource.
  - Pages are named by presentation layer (`/list`, `/calendar`, `/tree`, `/graph`) over the same task data.
  - Conventions are in `docs/DESIGN_DECISIONS.md`.
  - Tests use Vitest and Cypress; `yarn test:everything` runs the full suite.
