"""Example 3 — paginate a listing page and emit structured records.

Uses a public scraping sandbox so the example stays stable and polite. The shape
is the one you reuse on a real target: wait for the item selector, map each card
to a record, follow the next link.

    python3 03_extract_listings.py --pages 3
"""

from __future__ import annotations

import argparse
import asyncio
import json
from pathlib import Path

from playwright.async_api import Page, async_playwright
from scrapeless_session import browser_ws_url

START_URL = "https://books.toscrape.com/catalogue/page-1.html"
ITEM_SELECTOR = "article.product_pod"
OUTPUT = Path(__file__).resolve().parents[1] / "results" / "books.json"

RATING_WORDS = {"One": 1, "Two": 2, "Three": 3, "Four": 4, "Five": 5}


async def extract_page(page: Page) -> list[dict]:
    """Map every product card on the current page to a record."""
    await page.wait_for_selector(ITEM_SELECTOR, timeout=30_000)
    raw = await page.eval_on_selector_all(
        ITEM_SELECTOR,
        """
        cards => cards.map(card => ({
            title: card.querySelector('h3 a')?.getAttribute('title') ?? '',
            price: card.querySelector('.price_color')?.innerText.trim() ?? '',
            availability: card.querySelector('.availability')?.innerText.trim() ?? '',
            rating_class: card.querySelector('.star-rating')?.className ?? '',
            url: card.querySelector('h3 a')?.href ?? ''
        }))
        """,
    )

    records = []
    for item in raw:
        word = item.pop("rating_class").replace("star-rating", "").strip()
        item["rating"] = RATING_WORDS.get(word)
        item["price_value"] = float(item["price"].lstrip("£$")) if item["price"] else None
        records.append(item)
    return records


async def main() -> None:
    parser = argparse.ArgumentParser(description="Extract listings through the Scrapeless cloud browser.")
    parser.add_argument("--pages", type=int, default=2, help="How many pages to follow")
    args = parser.parse_args()

    async with async_playwright() as pw:
        browser = await pw.chromium.connect_over_cdp(browser_ws_url(session_ttl=420))
        try:
            page = await browser.new_page()
            await page.goto(START_URL, wait_until="domcontentloaded", timeout=60_000)

            records: list[dict] = []
            for page_number in range(1, args.pages + 1):
                batch = await extract_page(page)
                records.extend(batch)
                print(f"  page {page_number}: {len(batch)} items")

                next_link = page.locator("li.next a")
                if page_number == args.pages or await next_link.count() == 0:
                    break
                await next_link.first.click()
                await page.wait_for_load_state("domcontentloaded")

            in_stock = sum(1 for r in records if "In stock" in r["availability"])
            print(f"\n{len(records)} records, {in_stock} in stock")

            OUTPUT.parent.mkdir(parents=True, exist_ok=True)
            OUTPUT.write_text(
                json.dumps({"start_url": START_URL, "count": len(records), "items": records},
                           indent=2, ensure_ascii=False) + "\n",
                encoding="utf-8",
            )
            print(f"wrote {OUTPUT.relative_to(OUTPUT.parents[1])}")
        finally:
            await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
