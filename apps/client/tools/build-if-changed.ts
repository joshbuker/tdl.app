// Builds the web app for the browser tests, unless dist/spa already is the build of the current
// sources (see docs/design-decisions/test-driven-development.md). `pnpm test:e2e` runs it.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const CLIENT = 'apps/client';
const OUTPUT = `${CLIENT}/dist/spa`;
/** Beside the output, not in it, so it never ships with the app. */
const STORED = `${OUTPUT}.build.json`;

/** Single files the build reads. Those that don't exist are skipped. */
const ROOT_FILES = ['pnpm-lock.yaml', 'tsconfig.base.json'];
const CLIENT_FILES = [
  'env.d.ts',
  'eslint.config.js',
  'index.html',
  'package.json',
  'postcss.config.js',
  'quasar.config.ts',
  'tsconfig.json',
];
const PACKAGE_FILES = ['package.json', 'tsconfig.json'];

/** The variables quasar.config.ts reads, and those Quasar passes to the app. */
const BUILD_VARIABLE = /^(TDL|QCLI)_/;

/** What `dist/spa` was built from, and what the build wrote. */
interface StoredBuild {
  inputs: string;
  output: string;
}

/** The paths of the files under `directory`, at any depth; none if it doesn't exist. */
function filesUnder(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

/** A hash of the files' paths and contents, and of `extra`. */
function hashOf(root: string, files: string[], extra: unknown = null): string {
  const hash = createHash('sha256').update(JSON.stringify(extra));
  for (const file of files.toSorted()) {
    const content = readFileSync(file);
    hash.update(JSON.stringify([relative(root, file), content.length])).update(content);
  }
  return hash.digest('hex');
}

/** A hash of everything the web build depends on: its sources, configuration, variables and Node. */
export function inputsHash(
  root: string,
  env: Record<string, string | undefined>,
  nodeVersion = process.version,
): string {
  const client = join(root, CLIENT);
  const packages = join(root, 'packages');
  const packageRoots = readdirSync(packages).map((name) => join(packages, name));
  const single = [
    ...ROOT_FILES.map((name) => join(root, name)),
    ...CLIENT_FILES.map((name) => join(client, name)),
    ...readdirSync(client)
      .filter((name) => name.startsWith('.env'))
      .map((name) => join(client, name)),
    ...packageRoots.flatMap((path) => PACKAGE_FILES.map((name) => join(path, name))),
  ];
  const sources = [
    join(client, 'src'),
    join(client, 'public'),
    ...packageRoots.map((path) => join(path, 'src')),
  ]
    .flatMap(filesUnder)
    .filter((file) => !file.endsWith('.test.ts'));
  const variables = Object.entries(env)
    .filter(([name, value]) => BUILD_VARIABLE.test(name) && value !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return hashOf(
    root,
    [...single.filter((file) => existsSync(file)), ...sources],
    [nodeVersion, variables],
  );
}

const outputHash = (root: string): string => hashOf(root, filesUnder(join(root, OUTPUT)));

/** What the last build stored; null if that's nothing, or can't be read (e.g. it was cut short). */
function storedBuild(root: string): Partial<StoredBuild> | null {
  try {
    return JSON.parse(readFileSync(join(root, STORED), 'utf8')) as Partial<StoredBuild> | null;
  } catch {
    return null;
  }
}

function isBuilt(root: string, inputs: string): boolean {
  const build = storedBuild(root);
  if (build === null || !existsSync(join(root, OUTPUT, 'index.html'))) return false;
  // The output is checked too: a build run on its own, maybe with other variables, replaces it.
  return build.inputs === inputs && build.output === outputHash(root);
}

/** Runs `build` unless the output is already the build of these inputs. Returns whether it's there. */
export function buildIfChanged(
  root: string,
  env: Record<string, string | undefined>,
  build: () => boolean,
): boolean {
  const inputs = inputsHash(root, env);
  if (isBuilt(root, inputs)) return true;
  rmSync(join(root, STORED), { force: true });
  if (!build()) return false;
  // An input changed during the build may or may not be in it, so the next run builds again.
  if (inputsHash(root, env) === inputs) {
    const stored: StoredBuild = { inputs, output: outputHash(root) };
    writeFileSync(join(root, STORED), JSON.stringify(stored));
  }
  return true;
}

if (import.meta.main) {
  const root = join(import.meta.dirname, '../../..');
  let built = false;
  const ok = buildIfChanged(root, process.env, () => {
    built = true;
    const { status } = spawnSync('pnpm', ['--filter', '@tdl/client', 'build'], {
      cwd: root,
      stdio: 'inherit',
    });
    return status === 0;
  });
  if (!built) console.log('The web app is unchanged since its last build, so it is not rebuilt.');
  if (!ok) process.exitCode = 1;
}
