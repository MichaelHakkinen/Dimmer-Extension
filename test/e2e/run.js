/**
 * End-to-end tests: loads the real extension into temporary headless Chrome profiles.
 *
 *   npm test                    run every suite
 *   npm test -- charcoal popup  run selected suites
 *
 * CHROME_PATH   Chrome executable, if it isn't in a standard location
 * DIMMER_PATH   test another copy of the extension, e.g. an older version
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { runSuite } = require('./harness');

const SUITES_DIR = path.join(__dirname, 'suites');
// Each suite starts its own browser; too many at once makes timings unreliable
const MAX_PARALLEL = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)));

async function main() {
  const available = fs.readdirSync(SUITES_DIR).map(file => path.basename(file, '.js'));
  const requested = process.argv.slice(2);
  const unknown = requested.filter(name => !available.includes(name));
  if (unknown.length) throw new Error(`Unknown suite: ${unknown.join(', ')}. Available: ${available.join(', ')}`);

  // The schedule suite waits for a real minute to pass, so start it first
  const queue = (requested.length ? requested : available)
    .sort((a, b) => (b === 'schedule') - (a === 'schedule'));
  let passed = 0;
  let failed = 0;

  async function worker() {
    while (queue.length) {
      const name = queue.shift();
      const result = await runSuite(name, require(path.join(SUITES_DIR, name)));
      passed += result.passed;
      failed += result.failures.length;
      console.log(`${result.failures.length ? 'FAIL' : 'ok  '} ${name}: ${result.passed} passed, ${result.failures.length} failed`);
      result.failures.forEach(failure => console.log(`       - ${failure}`));
    }
  }

  await Promise.all(Array.from({ length: MAX_PARALLEL }, worker));
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
