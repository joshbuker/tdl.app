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

## Claude Code

Start Claude Code from inside `nix-shell`, and only once `pnpm install` has finished. `.mcp.json` gives it Quasar's documentation server, which answers from the Quasar packages installed in `apps/client`. The server looks for them only when it starts: started before or during the install, it says that Quasar isn't installed until it's started again.

To check it, ask Claude to look up a Quasar component, such as `QBtn`. If the answer is that Quasar isn't installed, type `/mcp`, choose `quasar` and reconnect. Do the same after updating Quasar.

## What Git doesn't carry

- **`.env`**, which only `docker compose` uses to run a real server. Make a new one (see [Self-hosting](self-hosting.md)).
- **The Android emulator's device** (`.android/`). Create it again when needed.
- **Unpushed branches.** `git branch --no-merged origin/main` lists those with work that isn't on GitHub.
- **Claude Code's memory and plan ledgers.** The memory is in `~/.claude/projects/<the repository's path, with dashes>/memory/`, so its folder name changes if the repository is somewhere else. The ledgers are in `.superpowers/sdd/`. Nothing depends on them: [Open items](open-items.md) says where the work stands.
