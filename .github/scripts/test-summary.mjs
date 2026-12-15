import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

function validCounts(counts, keys) {
  return (
    counts !== null &&
    typeof counts === 'object' &&
    keys.every((key) => Number.isSafeInteger(counts[key]) && counts[key] >= 0)
  )
}

function coverage(report) {
  if (report === null) return null
  const lines = report?.total?.lines
  if (
    !validCounts(lines, ['total', 'covered']) ||
    lines.total === 0 ||
    lines.covered > lines.total
  ) {
    throw new Error('Invalid line coverage')
  }
  return (100 * lines.covered) / lines.total
}

const directory = process.argv[2]
if (!directory) throw new Error('Usage: node test-summary.mjs <report-directory>')

const [frontend, currentReport, baseReport] = await Promise.all([
  readJson(join(directory, 'frontend-tests.json')),
  readJson(join(directory, 'coverage-current', 'coverage-summary.json')),
  readJson(join(directory, 'coverage-base', 'coverage-summary.json')),
])
const playwright = process.env.PLAYWRIGHT_TOTALS ? JSON.parse(process.env.PLAYWRIGHT_TOTALS) : null
if (
  frontend !== null &&
  !validCounts(frontend, ['numPassedTests', 'numFailedTests', 'numPendingTests', 'numTodoTests'])
) {
  throw new Error('Invalid frontend test totals')
}
if (
  playwright !== null &&
  !validCounts(playwright, ['passed', 'failed', 'skipped', 'flaky', 'errors'])
) {
  throw new Error('Invalid Playwright test totals')
}

const current = coverage(currentReport)
const base = coverage(baseReport)
console.log('## Test and coverage summary')
console.log('| Suite | Passed | Failed | Skipped |')
console.log('| --- | ---: | ---: | ---: |')
console.log(
  frontend
    ? `| Frontend | ${frontend.numPassedTests} | ${frontend.numFailedTests} | ${frontend.numPendingTests} |`
    : '| Frontend | Unavailable | Unavailable | Unavailable |',
)
console.log(
  playwright
    ? `| Playwright | ${playwright.passed} | ${playwright.failed} | ${playwright.skipped} |`
    : '| Playwright | Unavailable | Unavailable | Unavailable |',
)
if (frontend) console.log(`\nFrontend todo: ${frontend.numTodoTests}.`)
if (playwright) {
  console.log(`\nPlaywright flaky: ${playwright.flaky} (included in passed).`)
  console.log(`Playwright errors outside test cases: ${playwright.errors}.`)
}
console.log(
  current === null
    ? '\nFrontend source line coverage: unavailable.'
    : `\nFrontend source line coverage: ${current.toFixed(2)}%.`,
)
console.log(
  base === null || current === null
    ? 'Base coverage or delta: unavailable.'
    : `Base coverage: ${base.toFixed(2)}%; change: ${current - base >= 0 ? '+' : ''}${(current - base).toFixed(2)} percentage points.`,
)
