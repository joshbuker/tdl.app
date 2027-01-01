# TDL App

[tdl.app](https://tdl.app)

## Why

Everyone has things to do and priorities to juggle. Most todo apps don't model the one thing needed to capture everything and sort it properly: that some tasks have to wait for others. The few that do are tied to one platform or limited, and nearly all of them hold your data, which says a lot about you.

The goal is "mind like water": always knowing what to work on now, and trusting that nothing is forgotten.

## Core features

- **Next up, automatically.** Tasks link as prerequisites and postrequisites, and the app shows what can be done now and what is blocked.
- **Low friction.** Capturing a task and finding what to do next take as little effort as possible. Dates, tags and lists can be typed right in the title: "Call plumber tomorrow at 3pm #Home @phone".
- **Private.** The server can be self-hosted. End-to-end encryption is planned for version 2; until then, whoever runs the server can read what's on it.
- **Works with assistants.** Voice and AI assistants can manage tasks through an MCP server.
- **Scheduling.** Tasks are planned by date, time and duration, with auto-scheduling and time blocking (e.g. work tasks only in work hours) planned right after launch.

## How it looks

![Today, in the dark theme: the tasks to do now, with their dates, tags and lists](docs/screenshots/today-dark.png)

A task shows what has to come before it, and what is waiting for it:

![A task's details: notes, subtasks, prerequisites and postrequisites](docs/screenshots/task-dark.png)

The Tree page shows which tasks open up others. Green circles can be done now, and dashed ones wait:

![All tasks as a tree: each task with the tasks that wait on it underneath](docs/screenshots/tree-dark.png)

Filters can be as simple or as exact as needed, and one search box finds tasks and runs commands:

| Advanced filter | Search and commands |
| --- | --- |
| ![Building a filter from conditions and groups](docs/screenshots/filter-dark.png) | ![Searching for "book"](docs/screenshots/search-dark.png) |

It works the same on phones:

| Today | A task | Browse |
| --- | --- | --- |
| ![Today on a phone](docs/screenshots/phone-today-dark.png) | ![A task on a phone](docs/screenshots/phone-task-dark.png) | ![Lists and tags on a phone](docs/screenshots/phone-browse-dark.png) |

There is a light theme too:

![Today, in the light theme](docs/screenshots/today-light.png)

The app is still being built: the Calendar and Graph pages aren't there yet. `pnpm screenshots` takes these pictures again, from made-up tasks.

## Run it locally

With Docker, create a file named `.env` in this folder, with a random password and secret:

```sh
random() { head -c 32 /dev/urandom | sha256sum | cut -c1-64; }
cat > .env <<EOF
POSTGRES_PASSWORD=$(random)
AUTH_SECRET=$(random)
ORIGIN=http://localhost:3000
EOF
```

Then start it, and open <http://localhost:3000>:

```sh
docker compose up -d --build
```

The first build takes a few minutes. Run the same command again after changing the code. `docker compose down` stops it and keeps the data. [Self-hosting](docs/self-hosting.md) covers running a real server.

## How it's built

This is attempt #4 at building TDL App, built test-first from the outset:

- **Features are specified before they are built.** Specs in [`docs/features/`](docs/features/) give each feature's design intent, rules, and Given/When/Then scenarios.
- **Acceptance tests** exercise each scenario end to end.
- **Unit tests** cover the business logic, which is kept independent of the UI.

## Documentation

- [`docs/features/`](docs/features/): what the app does and why. This is the source of truth for behavior.
- [`docs/design-decisions/`](docs/design-decisions/): what we chose, what we chose it over, and why. Start with [test-driven development](docs/design-decisions/test-driven-development.md).
- [`docs/open-items.md`](docs/open-items.md): cross-cutting questions and next steps.
- [`docs/developing.md`](docs/developing.md): setting up a computer to work on it.
- [`docs/self-hosting.md`](docs/self-hosting.md): running your own server.
- [`docs/lessons-from-previous-attempts.md`](docs/lessons-from-previous-attempts.md): pitfalls from earlier attempts to avoid.
- [`historical-versions/`](historical-versions/): previous attempts, with full codebases.
