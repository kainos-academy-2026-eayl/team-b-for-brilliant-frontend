import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const summaryScript = fileURLToPath(new URL('./test-summary.mjs', import.meta.url))
const prSummary = fileURLToPath(new URL('./pr-summary.sh', import.meta.url))

function temporaryDirectory(context) {
  const dir = mkdtempSync(join(tmpdir(), 'frontend-test-summary-'))
  context.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function runSummary(dir, totals = '') {
  return spawnSync(process.execPath, [summaryScript, dir], {
    encoding: 'utf8',
    env: { ...process.env, PLAYWRIGHT_TOTALS: totals },
  })
}

test('summarizes Vitest, Playwright and coverage delta', (context) => {
  const dir = temporaryDirectory(context)
  writeFileSync(
    join(dir, 'frontend-tests.json'),
    JSON.stringify({ numPassedTests: 3, numFailedTests: 1, numPendingTests: 2, numTodoTests: 1 }),
  )
  for (const [name, covered] of [
    ['coverage-current', 8],
    ['coverage-base', 7],
  ]) {
    mkdirSync(join(dir, name))
    writeFileSync(
      join(dir, name, 'coverage-summary.json'),
      JSON.stringify({ total: { lines: { total: 10, covered } } }),
    )
  }
  const result = runSummary(
    dir,
    JSON.stringify({ passed: 4, failed: 1, skipped: 2, flaky: 1, errors: 0 }),
  )
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /\| Frontend \| 3 \| 1 \| 2 \|/)
  assert.match(result.stdout, /\| Playwright \| 4 \| 1 \| 2 \|/)
  assert.match(result.stdout, /80\.00%/)
  assert.match(result.stdout, /\+10\.00 percentage points/)
  assert.match(result.stdout, /Frontend todo: 1/)
})

test('marks missing reports unavailable and rejects invalid figures', (context) => {
  const dir = temporaryDirectory(context)
  const missing = runSummary(dir)
  assert.equal(missing.status, 0, missing.stderr)
  assert.match(missing.stdout, /\| Frontend \| Unavailable \| Unavailable \| Unavailable \|/)
  assert.match(missing.stdout, /\| Playwright \| Unavailable \| Unavailable \| Unavailable \|/)
  assert.match(missing.stdout, /Base coverage or delta: unavailable/)
  writeFileSync(join(dir, 'frontend-tests.json'), '{"numPassedTests":-1}')
  const invalid = runSummary(dir)
  assert.notEqual(invalid.status, 0)
  assert.match(invalid.stderr, /Invalid frontend test totals/)
})

test('collects test harness results for the health report', (context) => {
  const dir = temporaryDirectory(context)
  const results = join(dir, 'results')
  const result = spawnSync('bash', [prSummary, 'collect', join(dir, 'scans'), results], {
    encoding: 'utf8',
    env: {
      ...process.env,
      SCANNERS: JSON.stringify([{ id: 'harness', name: 'Test harness', job: 'e2e', reportless: true }]),
      NEEDS: JSON.stringify({
        e2e: { result: 'success', outputs: { result: 'fail', run_url: 'https://example.com/run' } },
      }),
    },
  })
  assert.equal(result.status, 0, result.stderr)
  const collected = JSON.parse(readFileSync(join(results, 'harness.json'), 'utf8'))
  assert.equal(collected.status, 'fail')
  assert.equal(collected.url, 'https://example.com/run')
})

test('keeps test results across scanner updates and replaces stale results', (context) => {
  const dir = temporaryDirectory(context)
  const ciResults = join(dir, 'ci')
  const zapResults = join(dir, 'zap')
  mkdirSync(ciResults)
  mkdirSync(zapResults)
  writeFileSync(
    join(ciResults, 'scanner.json'),
    JSON.stringify({ id: 'ci', name: 'CI scanner', status: 'pass', findingsKnown: false }),
  )
  writeFileSync(
    join(ciResults, 'tests.json'),
    JSON.stringify({
      kind: 'test-summary',
      markdown: '## Test and coverage summary\n\n| Playwright | 4 | 1 | 2 |',
    }),
  )
  writeFileSync(
    join(zapResults, 'scanner.json'),
    JSON.stringify({ id: 'zap', name: 'ZAP scanner', status: 'pass', findingsKnown: false }),
  )
  function render(existing, results, source, output) {
    const result = spawnSync('bash', [prSummary, 'render', existing, results, source, output], {
      encoding: 'utf8',
      env: { ...process.env, HEAD_SHA: 'same-commit' },
    })
    assert.equal(result.status, 0, result.stderr)
    return readFileSync(output, 'utf8')
  }
  const first = join(dir, 'first.md')
  const second = join(dir, 'second.md')
  const third = join(dir, 'third.md')
  render('-', ciResults, 'ci', first)
  const withZap = render(first, zapResults, 'zap', second)
  assert.match(withZap, /CI scanner/)
  assert.match(withZap, /ZAP scanner/)
  assert.match(withZap, /\| Playwright \| 4 \| 1 \| 2 \|/)
  assert.match(withZap, /All scans passed/)

  writeFileSync(
    join(ciResults, 'tests.json'),
    JSON.stringify({
      kind: 'test-summary',
      markdown: 'Test and coverage results are unavailable.',
    }),
  )
  const updated = render(second, ciResults, 'ci', third)
  assert.match(updated, /Test and coverage results are unavailable/)
  assert.doesNotMatch(updated, /\| Playwright \| 4 \| 1 \| 2 \|/)
  assert.match(updated, /ZAP scanner/)
})
