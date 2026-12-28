# Version pins

Dependencies pinned to an exact version or held below their latest, why, and what would lift each pin (see [Version pins](docs/design-decisions/version-pins.md)).

| Dependency | Pinned to | Latest | Why | Lift when |
| --- | --- | --- | --- | --- |
| `typescript` (root and `apps/client`) | 6.0.3 | 7.0.2 | typescript-eslint (8.72.2) supports TypeScript below 6.1 only, and its type-aware rules need it. The client matches the root. | typescript-eslint supports TypeScript 7. |
| pnpm (`packageManager`, `shell.nix`) | 12.30.1 | 12.31.0 | nixos-unstable's pnpm (12.9.0) has GHSA-jg5c-8mvg-5wph (critical), so `shell.nix` provides npm's own build at this version, by checksum (see [Updating pnpm](#updating-pnpm)), and `packageManager` names the same version, so local and CI installs agree. 12.31.0 was 3 days old. | nixos-unstable ships 12.10.0 or later: use its pnpm again, and match `packageManager` to it. Until then, bump both by hand. |
| `drizzle-orm` | 1.0.0-rc.5 | 1.0.0-rc.5 (release candidate) | Pinned to the 1.0 release candidate until 1.0 is stable (see [Drizzle](docs/design-decisions/drizzle.md)). | Drizzle 1.0 is stable. |
| `drizzle-kit` | 1.0.0-rc.5 | 1.0.0-rc.5 (release candidate) | Must match `drizzle-orm`; same release candidate pin. | Drizzle 1.0 is stable; lift together with `drizzle-orm`. |
| `@playwright/test` (`apps/client`) | 1.65.2 | 1.66.1 | Must match nixpkgs' `playwright-driver`, whose browsers `shell.nix` provides (Playwright's own downloads don't run on NixOS). | nixos-unstable updates `playwright-driver`; bump to its version. |
| `@sqlite.org/sqlite-wasm` (`apps/client`) | 3.54.1-build1 | 3.54.1-build1 | Every release carries a `-buildN` prerelease tag, and semver ranges don't match prereleases of other versions, so a range wouldn't follow it. Pinned exactly and bumped by hand. | The package publishes plain versions; then use a caret range. |
| `@quasar/mcp` (`.mcp.json`) | 1.1.0 | 1.1.0 | `.mcp.json` runs it with `npx`, outside pnpm's lockfile, release-age check and licence check, so the exact version keeps what runs fixed. | Never: bump it by hand, after checking the new version's licence (MIT for 1.1.0) and that it is a few days old, as pnpm's `minimumReleaseAge` would. |
| `electron` (`apps/client/src-electron`) | 45.4.1 | 45.4.1 | Must match nixpkgs' `electron`, which `shell.nix` runs in its place (Electron's own download doesn't run on NixOS). Quasar runs Electron from `src-electron`'s `package.json`. | nixos-unstable updates `electron`; bump to its version (check with `nix-instantiate --eval -E '(import (fetchTarball "https://channels.nixos.org/nixos-unstable/nixexprs.tar.xz") {}).electron.version'`). |
| `markdown-it` (`apps/client`) | 15.2.1 | 15.2.1 | Let through the 7-day release-age gate by name (`minimumReleaseAgeExclude` in `pnpm-workspace.yaml`) at 15.2.1, which fixes GHSA-fr4w-pm8g-6jv6, and pinned exactly so nothing newer comes through the exception (see [Markdown rendering](docs/design-decisions/markdown-rendering.md)). | On or after 2026-12-30: remove it from `minimumReleaseAgeExclude` and use a caret range. |
| `minisearch` (`packages/app-core`) | 7.3.0 | 7.3.0 | Let through the 7-day release-age gate by name (`minimumReleaseAgeExclude` in `pnpm-workspace.yaml`) at 7.3.0, which fixes the index's clean-up after removals, something sync triggers constantly. Pinned exactly so nothing newer comes through the exception (see [Client search](docs/design-decisions/client-search.md)). | On or after 2026-12-29: remove it from `minimumReleaseAgeExclude` and use a caret range. |
| `temporal-polyfill` (`packages/domain`, `apps/client`) | 1.0.9 | 1.0.9 | Pinned exactly because the client's date results must match the built-in `Temporal` the server and newer devices use, and the domain's tests run once against this exact version (see [Temporal, with a polyfill where it's missing](docs/design-decisions/temporal-with-polyfill.md)). | Every platform we support ships `Temporal` natively, so the polyfill and its boot step are removed; or a newer version passes the domain's date tests (run with the polyfill forced) and a caret range is acceptable. |
| `fractional-indexing` (`packages/domain`) | 4.0.0 | 4.0.0 | Released 2026-06-25 and pinned exactly while 4.x proves stable; a single dependency-free module, used only through `packages/domain/src/subtasks.ts` (see [Fractional indexing](docs/design-decisions/fractional-indexing.md)). | On or after 2027-01-24, if 4.x has had no breaking release: use a caret range. |
| `diff` (`apps/client`) | 9.0.0 | 10.0.1 | 10 was 5 days old when this was added, held back by the 7-day release-age gate. Pinned exactly; used only through `apps/client/src/display/notes-diff.ts` (see [Comparing notes](docs/design-decisions/notes-diff.md)). | 10 is over 7 days old: move to it as an ordinary update, once the tests of `notes-diff.ts` pass on it, and use a caret range. |

## Updating pnpm

`pmOnFail: error` in `pnpm-workspace.yaml` stops any pnpm other than the one `package.json` names, so `shell.nix` and `package.json` change together. While `shell.nix` provides npm's build:

1. Pick a version at least 7 days old, with no known vulnerability.
2. For each build in `shell.nix` (`exe.linux-x64-musl`, `exe.linux-arm64-musl`, `exe.darwin-arm64`), check that pnpm's own release workflow built it from that version's tag. The last line prints the checksum for `shell.nix`, only if the check passed:

   ```sh
   v=12.30.1 p=@pnpm/exe.linux-x64-musl d=$(mktemp -d)
   curl -fsS "$(npm view "$p@$v" dist.tarball)" -o "$d/pkg.tgz"
   curl -fsS "https://registry.npmjs.org/-/npm/v1/attestations/$p@$v" | node -e 'const { attestations } = JSON.parse(fs.readFileSync(0)); console.log(JSON.stringify(attestations.find((a) => a.predicateType.includes("slsa.dev/provenance")).bundle))' > "$d/bundle.json"
   gh attestation verify "$d/pkg.tgz" --repo pnpm/pnpm --bundle "$d/bundle.json" --digest-alg sha512 \
     --cert-identity "https://github.com/pnpm/pnpm/.github/workflows/release.yml@refs/tags/v$v" &&
     node -p '"sha512-" + crypto.createHash("sha512").update(fs.readFileSync(process.argv[1])).digest("base64")' "$d/pkg.tgz"
   ```

3. Set the version and checksums in `shell.nix`, and `packageManager` in `package.json`. Start a new `nix-shell`, run `pnpm install` to update the lockfile, then `pnpm check:audit`.
