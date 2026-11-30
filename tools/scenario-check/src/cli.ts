// Checks that spec scenarios have acceptance tests. Run from the repository root,
// after `pnpm test` has written reports/vitest.json (and `pnpm test:e2e` reports/playwright.json,
// `pnpm test:electron` reports/playwright-electron.json).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkScenarios, countRequiredScenarios } from './check.ts';
import { readPlaywrightReport, readVitestReport } from './report.ts';
import { parseSpec } from './specs.ts';

const featuresDir = 'docs/features';
const reportPath = 'reports/vitest.json';
const playwrightReportPaths = ['reports/playwright.json', 'reports/playwright-electron.json'];

const specs = readdirSync(featuresDir, { recursive: true, encoding: 'utf8' })
  .filter((path) => path.endsWith('.md') && !path.split('/').includes('README.md'))
  .sort()
  .map((path) => parseSpec(readFileSync(join(featuresDir, path), 'utf8'), path));

const scope = JSON.parse(readFileSync('scenario-scope.json', 'utf8')) as Record<string, string[]>;

if (!existsSync(reportPath)) {
  console.error(`${reportPath} not found: run pnpm test first`);
  process.exit(1);
}
const results = readVitestReport(JSON.parse(readFileSync(reportPath, 'utf8')));
for (const path of playwrightReportPaths) {
  if (existsSync(path)) results.push(...readPlaywrightReport(JSON.parse(readFileSync(path, 'utf8'))));
}

const problems = checkScenarios(specs, scope, results);
for (const problem of problems) {
  console.log(`${problem.kind}: ${problem.feature} › ${problem.scenario}`);
}
if (problems.length > 0) process.exit(1);
console.log(`Checked ${String(countRequiredScenarios(specs, scope))} scenarios: none missing or skipped.`);
