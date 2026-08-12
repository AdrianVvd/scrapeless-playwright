/**
 * Example 3 — paginate a listing page and emit structured records.
 *
 * Uses a public scraping sandbox so the example stays stable and polite. The
 * shape is the one you reuse on a real target: wait for the item selector, map
 * each card to a record, follow the next link.
 *
 *   node 03-extract-listings.mjs --pages 3
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { chromium } from 'playwright-core';

import { browserWsUrl } from './session.mjs';

const START_URL = 'https://books.toscrape.com/catalogue/page-1.html';
const ITEM_SELECTOR = 'article.product_pod';
const OUTPUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'results', 'books-node.json');

const RATING_WORDS = { One: 1, Two: 2, Three: 3, Four: 4, Five: 5 };

/** Map every product card on the current page to a record. */
async function extractPage(page) {
  await page.waitForSelector(ITEM_SELECTOR, { timeout: 30_000 });
  const raw = await page.$$eval(ITEM_SELECTOR, (cards) =>
    cards.map((card) => ({
      title: card.querySelector('h3 a')?.getAttribute('title') ?? '',
      price: card.querySelector('.price_color')?.innerText.trim() ?? '',
      availability: card.querySelector('.availability')?.innerText.trim() ?? '',
      rating_class: card.querySelector('.star-rating')?.className ?? '',
      url: card.querySelector('h3 a')?.href ?? '',
    })),
  );

  return raw.map(({ rating_class: ratingClass, ...item }) => ({
    ...item,
    rating: RATING_WORDS[ratingClass.replace('star-rating', '').trim()] ?? null,
    price_value: item.price ? Number(item.price.replace(/^[£$]/, '')) : null,
  }));
}

const { values } = parseArgs({ options: { pages: { type: 'string', default: '2' } } });
const pageCount = Number(values.pages);

// A cold cloud session can take longer than Playwright's 30s connect default.
const browser = await chromium.connectOverCDP(browserWsUrl({ sessionTtl: 420 }), { timeout: 90_000 });
try {
  const page = await browser.newPage();
  await page.goto(START_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });

  const records = [];
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const batch = await extractPage(page);
    records.push(...batch);
    console.log(`  page ${pageNumber}: ${batch.length} items`);

    const nextLink = page.locator('li.next a');
    if (pageNumber === pageCount || (await nextLink.count()) === 0) break;
    await nextLink.first().click();
    await page.waitForLoadState('domcontentloaded');
  }

  const inStock = records.filter((record) => record.availability.includes('In stock')).length;
  console.log(`\n${records.length} records, ${inStock} in stock`);

  await mkdir(dirname(OUTPUT), { recursive: true });
  await writeFile(
    OUTPUT,
    `${JSON.stringify({ start_url: START_URL, count: records.length, items: records }, null, 2)}\n`,
    'utf8',
  );
  console.log(`wrote results/${OUTPUT.split(/[\\/]/).pop()}`);
} finally {
  await browser.close();
}
