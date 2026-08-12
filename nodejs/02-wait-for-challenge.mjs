/**
 * Example 2 — the mistake that makes a working scraper look broken.
 *
 * `domcontentloaded` fires on the *challenge* page, not the real one. Read
 * page.content() at that moment and you get a few KB of interstitial, conclude
 * the site blocked you, and discard a session that was about to succeed.
 *
 * The interstitial duration is variable — observed settling at ~6s on one run
 * and still pending at 10s on the next against the same URL. So poll until the
 * page stops looking like an interstitial, with a ceiling; never hard-code a sleep.
 *
 *   node 02-wait-for-challenge.mjs [url]
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

import { browserWsUrl } from './session.mjs';

const DEFAULT_URL = 'https://www.g2.com/categories/crm';
const POLL_INTERVAL_MS = 2_000;
const SETTLE_TIMEOUT_MS = 40_000;
// Below this, you are almost certainly holding an interstitial rather than content.
const INTERSTITIAL_BYTE_CEILING = 20_000;

const OUTPUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'results', 'challenge-timing-node.json');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Read page size and title, tolerating a redirect in flight.
 *
 * While the challenge hands off to the real page, Playwright throws
 * "Unable to retrieve content because the page is navigating and changing the
 * content." That is a state to wait through, not an error to crash on.
 */
async function samplePage(page) {
  try {
    const html = await page.content();
    return { bytes: html.length, title: await page.title() };
  } catch (error) {
    if (error.message?.includes('navigating and changing')) {
      return { bytes: null, title: '<navigating>' };
    }
    throw error;
  }
}

async function waitForContent(page) {
  const started = Date.now();
  const timeline = [];
  let previous = 0;

  while (Date.now() - started < SETTLE_TIMEOUT_MS) {
    const { bytes, title } = await samplePage(page);
    const elapsed = Number(((Date.now() - started) / 1000).toFixed(1));

    const sample = {
      at_second: elapsed,
      html_bytes: bytes,
      title,
      navigating: bytes === null,
      looks_like_interstitial: bytes !== null && bytes < INTERSTITIAL_BYTE_CEILING,
    };
    timeline.push(sample);

    if (bytes === null) {
      console.log(`  t=${String(elapsed).padStart(5)}s          —       redirect in flight (content unreadable)`);
    } else {
      const marker = sample.looks_like_interstitial ? 'interstitial' : 'CONTENT';
      const growth = previous ? `+${(bytes - previous).toLocaleString()}` : '';
      console.log(
        `  t=${String(elapsed).padStart(5)}s  ${bytes.toLocaleString().padStart(9)} bytes ` +
          `${growth.padStart(10)}  ${marker.padEnd(12)} ${JSON.stringify(title.slice(0, 40))}`,
      );
      previous = bytes;

      if (!sample.looks_like_interstitial) return { timeline, settled: sample };
    }

    await sleep(POLL_INTERVAL_MS);
  }

  return { timeline, settled: null };
}

const url = process.argv[2] ?? DEFAULT_URL;
// A cold cloud session can take longer than Playwright's 30s connect default.
const browser = await chromium.connectOverCDP(browserWsUrl({ sessionTtl: 300 }), { timeout: 90_000 });
let exitCode = 0;

try {
  const page = await browser.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  console.log(`navigated to ${url}, polling until content appears:`);

  const { timeline, settled } = await waitForContent(page);

  if (settled) {
    console.log(`\nsettled at t=${settled.at_second}s with ${settled.html_bytes.toLocaleString()} bytes.`);
    console.log(
      `Reading immediately after domcontentloaded would have returned ` +
        `${timeline[0].html_bytes ?? 'an unreadable page'} bytes instead.`,
    );
  } else {
    console.log(
      `\nnot settled within ${SETTLE_TIMEOUT_MS / 1000}s — raise SETTLE_TIMEOUT_MS, ` +
        `or this target needs a session warm-up (visit the homepage first).`,
    );
    exitCode = 1;
  }

  await mkdir(dirname(OUTPUT), { recursive: true });
  await writeFile(OUTPUT, `${JSON.stringify({ url, settled, timeline }, null, 2)}\n`, 'utf8');
  console.log(`wrote results/${OUTPUT.split(/[\\/]/).pop()}`);
} finally {
  await browser.close();
}

process.exit(exitCode);
