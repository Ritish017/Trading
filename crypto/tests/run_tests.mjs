/**
 * Opaque-Box E2E Test Suite Runner
 * Executes Tier 1, Tier 2, Tier 3, and Tier 4 test suites.
 */

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const testFiles = [
  'tests/e2e/tier1_features.test.ts',
  'tests/e2e/tier2_boundaries.test.ts',
  'tests/e2e/tier3_pairwise.test.ts',
  'tests/e2e/tier4_workloads.test.ts'
];

console.log('================================================================');
console.log('Crypto Labs & Intelligence Dashboard — 4-Tier Opaque-Box E2E Runner');
console.log('================================================================');
console.log(`Running in: ${projectRoot}`);
console.log(`Test Files:\n  ${testFiles.join('\n  ')}\n`);

const child = spawn(
  process.execPath,
  ['--experimental-strip-types', '--test', ...testFiles],
  {
    cwd: projectRoot,
    stdio: 'inherit'
  }
);

child.on('close', (code) => {
  if (code === 0) {
    console.log('\n================================================================');
    console.log('SUCCESS: All 4 Tiers of Opaque-Box E2E Tests Passed 100%!');
    console.log('================================================================');
    process.exit(0);
  } else {
    console.error(`\nFAILED: Test run exited with code ${code}`);
    process.exit(code ?? 1);
  }
});
