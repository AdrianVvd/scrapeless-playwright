/**
 * Example 1 — connect Playwright to the Scrapeless cloud browser and check the fingerprint.
 *
 * Loads a public bot-detection test page and records what it reports about the
 * browser. This is the "is my automation detectable?" baseline.
 *
 *   node 01-hello-cdp.mjs
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

import { browserWsUrl, redacted } from './session.mjs';

const TEST_PAGE = 'https://bot.sannysoft.com/';
const OUTPUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'results', 'fingerprint-node.json');

const REPORTED_CHECKS = [
  'WebDriver (New)',
  'WebDriver Advanced',
  'Chrome (New)',
  'Plugins Length (Old)',
  'Languages (Old)',
  'WebGL Vendor',
];

const wsUrl = browserWsUrl({ sessionTtl: 180 });
console.log(`connecting to ${redacted(wsUrl)}`);

// A cold cloud session can take longer than Playwright's 30s connect default.
const browser = await chromium.connectOverCDP(wsUrl, { timeout: 90_000 });
try {
  const page = await browser.newPage();
  await page.goto(TEST_PAGE, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForTimeout(4_000);

  // The test page renders one row per check: <td>name</td><td>result</td>.
  // Names arrive with embedded newlines ("WebDriver\n(New)"), so collapse
  // whitespace or every lookup by name silently misses.
  const checks = await page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('tr')]
        .map((row) => [...row.querySelectorAll('td')].map((cell) => cell.innerText.trim()))
        .filter((cells) => cells.length >= 2 && cells[0])
        .map((cells) => [cells[0].replace(/\s+/g, ' '), cells[1].replace(/\s+/g, ' ')]),
    ),
  );

  const userAgent = await page.evaluate(() => navigator.userAgent);
  const webdriver = await page.evaluate(() => navigator.webdriver);

  console.log(`user agent : ${userAgent}`);
  console.log(`webdriver  : ${webdriver}`);
  for (const name of REPORTED_CHECKS) {
    if (name in checks) console.log(`${name.padEnd(22)}: ${checks[name]}`);
  }

  await mkdir(dirname(OUTPUT), { recursive: true });
  await writeFile(
    OUTPUT,
    `${JSON.stringify({ test_page: TEST_PAGE, user_agent: userAgent, navigator_webdriver: webdriver, checks }, null, 2)}\n`,
    'utf8',
  );
  console.log(`wrote results/${OUTPUT.split(/[\\/]/).pop()}`);
} finally {
  await browser.close();
}
