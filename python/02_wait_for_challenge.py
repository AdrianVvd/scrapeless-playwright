"""Example 2 — the mistake that makes a working scraper look broken.

`domcontentloaded` fires on the *challenge* page, not the real one. Read
page.content() at that moment and you get a few KB of interstitial, conclude the
site blocked you, and throw away a session that was about to succeed.

Two things this script demonstrates:

1. How long the interstitial actually lasts — it is variable. Observed on the
   same URL: settled by ~6s on one run, still pending at 10s on the next. Any
   hard-coded sleep is either too slow or a coin flip.
2. The right shape: poll until the page stops looking like an interstitial, with
   a ceiling. Tolerate the redirect-in-flight error while you wait.

    python3 02_wait_for_challenge.py [url]
"""

from __future__ import annotations

import asyncio
import json
import sys
import time
from pathlib import Path

from playwright.async_api import Error as PlaywrightError
from playwright.async_api import Page, async_playwright
from scrapeless_session import browser_ws_url

DEFAULT_URL = "https://www.g2.com/categories/crm"

POLL_INTERVAL_SECONDS = 2
SETTLE_TIMEOUT_SECONDS = 40
# Below this, you are almost certainly holding an interstitial rather than content.
INTERSTITIAL_BYTE_CEILING = 20_000

OUTPUT = Path(__file__).resolve().parents[1] / "results" / "challenge-timing.json"


async def sample_page(page: Page) -> tuple[int | None, str]:
    """Read page size and title, tolerating a redirect in flight.

    While the challenge hands off to the real page, Playwright raises
    "Unable to retrieve content because the page is navigating and changing
    the content." That is a state to wait through, not an error to crash on —
    a scraper that calls page.content() once dies exactly here.
    """
    try:
        html = await page.content()
        return len(html), await page.title()
    except PlaywrightError as error:
        if "navigating and changing" in str(error):
            return None, "<navigating>"
        raise


async def wait_for_content(page: Page) -> tuple[list[dict], dict | None]:
    """Poll until the page looks like content. Returns (timeline, settled_sample)."""
    started = time.monotonic()
    timeline: list[dict] = []
    previous = 0

    while time.monotonic() - started < SETTLE_TIMEOUT_SECONDS:
        byte_count, title = await sample_page(page)
        elapsed = round(time.monotonic() - started, 1)

        sample = {
            "at_second": elapsed,
            "html_bytes": byte_count,
            "title": title,
            "navigating": byte_count is None,
            "looks_like_interstitial": byte_count is not None and byte_count < INTERSTITIAL_BYTE_CEILING,
        }
        timeline.append(sample)

        if byte_count is None:
            print(f"  t={elapsed:>5}s  {'—':>9}       redirect in flight (content unreadable)")
        else:
            marker = "interstitial" if sample["looks_like_interstitial"] else "CONTENT"
            growth = f"+{byte_count - previous:,}" if previous else ""
            print(f"  t={elapsed:>5}s  {byte_count:>9,} bytes {growth:>10}  {marker:12} {title[:40]!r}")
            previous = byte_count

            if not sample["looks_like_interstitial"]:
                return timeline, sample

        await asyncio.sleep(POLL_INTERVAL_SECONDS)

    return timeline, None


async def main() -> int:
    url = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_URL

    async with async_playwright() as pw:
        browser = await pw.chromium.connect_over_cdp(browser_ws_url(session_ttl=300))
        try:
            page = await browser.new_page()
            await page.goto(url, wait_until="domcontentloaded", timeout=60_000)
            print(f"navigated to {url}, polling until content appears:")

            timeline, settled = await wait_for_content(page)

            if settled:
                print(f"\nsettled at t={settled['at_second']}s with {settled['html_bytes']:,} bytes.")
                print(f"Reading immediately after domcontentloaded would have returned "
                      f"{timeline[0]['html_bytes'] or 'an unreadable page'} bytes instead.")
            else:
                print(f"\nnot settled within {SETTLE_TIMEOUT_SECONDS}s — raise SETTLE_TIMEOUT_SECONDS, "
                      f"or this target needs a session warm-up (visit the homepage first).")

            OUTPUT.parent.mkdir(parents=True, exist_ok=True)
            OUTPUT.write_text(
                json.dumps({"url": url, "settled": settled, "timeline": timeline}, indent=2) + "\n",
                encoding="utf-8",
            )
            print(f"wrote {OUTPUT.relative_to(OUTPUT.parents[1])}")
            return 0 if settled else 1
        finally:
            await browser.close()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
