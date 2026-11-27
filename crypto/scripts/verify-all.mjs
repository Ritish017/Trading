import { execSync } from 'node:child_process';

function runStep(name, command) {
  console.log(`\n========================================`);
  console.log(`[STEP] ${name}`);
  console.log(`[CMD]  ${command}`);
  console.log(`========================================`);
  try {
    execSync(command, { stdio: 'inherit', cwd: process.cwd() });
    console.log(`[PASS] ${name} succeeded.`);
  } catch (err) {
    console.error(`[FAIL] ${name} failed with error.`);
    process.exit(1);
  }
}

console.log('>>> Starting Automated Verification Suite (100% Pass Enforced) <<<');

// 1. Run Vitest Unit & Integration Suites (All 216 tests)
runStep('Vitest Suite', 'npx vitest run');

// 2. Run 4-Tier Opaque-Box E2E Test Suite (All 93 tests)
runStep('Opaque-Box E2E Suite', 'node tests/run_tests.mjs');

// 3. Strict TypeScript Typecheck
runStep('TypeScript Compilation Check', 'npx tsc --noEmit');

// 4. Vite Production Build
runStep('Vite Production Build', 'npx vite build');

console.log('\n>>> ALL VERIFICATION STEPS PASSED WITH 100% SUCCESS <<<');
