// Checks every installed dependency's licence against licence-policy.json.
// Run from the repository root, after `pnpm install` and `pnpm install:apps`. `--recursive` covers
// every workspace package, not just the root one; nested install roots (roots.ts) are checked
// separately. It reads installed `node_modules`, not lockfiles.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findViolations, type Policy, type Violation } from './policy.ts';
import { findNestedRoots } from './roots.ts';

type ByLicence = Record<string, { name: string; versions: string[] }[]>;

const policy = JSON.parse(readFileSync('licence-policy.json', 'utf8')) as Policy;

function licencesIn(args: string[]): ByLicence {
  return JSON.parse(execFileSync('pnpm', ['licenses', 'list', '--json', ...args], { encoding: 'utf8' })) as ByLicence;
}

const violations: Violation[] = [];
console.log('Checking .');
violations.push(...findViolations(licencesIn(['--recursive']), policy));
for (const root of findNestedRoots('.')) {
  if (!existsSync(join(root, 'node_modules'))) {
    console.error(`${root} isn't installed: run \`pnpm install:apps\``);
    process.exit(1);
  }
  console.log(`Checking ${root}`);
  violations.push(...findViolations(licencesIn(['-C', root]), policy));
}
for (const v of violations) {
  console.log(`${v.name}@${v.versions.join(', ')}: ${v.licence}`);
}
process.exit(violations.length > 0 ? 1 : 0);
