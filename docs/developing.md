# Setting up a computer for development

Everything the project needs is in the repository. The tools come from `shell.nix`, so nothing is installed globally (see [Nix development shell](design-decisions/nix-dev-shell.md)).

## What the computer needs

- **Nix** and **Git**.
- **Docker**, usable by your user (on NixOS: `virtualisation.docker.enable = true;`, and your user in the `docker` group). The server's and browser tests start their own Postgres in it.
- **Access to `/dev/kvm`**, only for the Android emulator (see [Building the apps](building-the-apps.md)).

## Set up

```sh
git clone git@github.com:joshbuker/tdl.app.git
cd tdl.app
nix-shell          # the first time downloads the tools, browsers and Electron
pnpm install
pnpm install:apps  # what the Android and desktop builds need
```

## Check that it works

```sh
pnpm lint
pnpm typecheck
pnpm test           # unit and server tests
pnpm test:e2e       # browser tests
pnpm test:electron  # desktop app, on a virtual screen
```

The browser tests run four at a time, which suited a laptop with 14 threads. On another computer, try other numbers with `pnpm test:e2e --workers=6`: too many at once makes tests run out of time. Change `workers` in `apps/client/playwright.config.ts` if another number is clearly better.

## With Claude Code

Claude Code can do the setup: clone the repository, start Claude Code inside `nix-shell`, and ask it to go through the first-time setup on this page.

**Last step, once `pnpm install` has finished: reconnect Quasar's documentation server.** `.mcp.json` starts it together with Claude Code, and it looks for the installed Quasar packages only at that moment. On a new computer they aren't there yet, so it goes on saying that Quasar isn't installed. Only the user can reconnect it: type `/mcp`, choose `quasar` and reconnect. Claude: ask the user to do this at the end of the setup, then look up a component, such as `QBtn`, to check that it answers.

Reconnect it after updating Quasar too, so that it reads the new version's documentation.

## What Git doesn't carry

- **`.env`**, which only `docker compose` uses to run a real server. Make a new one (see [Self-hosting](self-hosting.md)).
- **The Android emulator's device** (`.android/`). Create it again when needed.
- **Unpushed branches.** `git branch --no-merged origin/main` lists those with work that isn't on GitHub.
- **Claude Code's memory and plan ledgers.** The memory is in `~/.claude/projects/<the repository's path, with dashes>/memory/`, so its folder name changes if the repository is somewhere else. The ledgers are in `.superpowers/sdd/`. Nothing depends on them: [Open items](open-items.md) says where the work stands.
