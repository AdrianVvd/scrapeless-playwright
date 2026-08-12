"""Example 1 — connect Playwright to the Scrapeless cloud browser and check the fingerprint.

Loads a public bot-detection test page and records what it reports about the
browser. This is the "is my automation detectable?" baseline.

    python3 01_hello_cdp.py
"""

from __future__ import annotations

import asyncio
import json
from pathlib import Path

from playwright.async_api import async_playwright
from scrapeless_session import browser_ws_url, redacted

TEST_PAGE = "https://bot.sannysoft.com/"
OUTPUT = Path(__file__).resolve().parents[1] / "results" / "fingerprint.json"


async def main() -> None:
    ws_url = browser_ws_url(session_ttl=180)
    print(f"connecting to {redacted(ws_url)}")

    async with async_playwright() as pw:
        browser = await pw.chromium.connect_over_cdp(ws_url)
        try:
            page = await browser.new_page()
            await page.goto(TEST_PAGE, wait_until="domcontentloaded", timeout=60_000)
            await page.wait_for_timeout(4_000)

            # The test page renders one row per check: <td>name</td><td>result</td>.
            # Names arrive with embedded newlines ("WebDriver\n(New)"), so collapse
            # whitespace or every lookup by name silently misses.
            checks = await page.evaluate("""
                () => Object.fromEntries(
                    [...document.querySelectorAll('tr')]
                        .map(row => [...row.querySelectorAll('td')].map(cell => cell.innerText.trim()))
                        .filter(cells => cells.length >= 2 && cells[0])
                        .map(cells => [cells[0].replace(/\\s+/g, ' '), cells[1].replace(/\\s+/g, ' ')])
                )
            """)
            user_agent = await page.evaluate("() => navigator.userAgent")
            webdriver = await page.evaluate("() => navigator.webdriver")

            print(f"user agent : {user_agent}")
            print(f"webdriver  : {webdriver}")
            for name in ("WebDriver (New)", "WebDriver Advanced", "Chrome (New)",
                         "Plugins Length (Old)", "Languages (Old)", "WebGL Vendor"):
                if name in checks:
                    print(f"{name:22}: {checks[name]}")

            OUTPUT.parent.mkdir(parents=True, exist_ok=True)
            OUTPUT.write_text(
                json.dumps(
                    {"test_page": TEST_PAGE, "user_agent": user_agent,
                     "navigator_webdriver": webdriver, "checks": checks},
                    indent=2, ensure_ascii=False,
                ) + "\n",
                encoding="utf-8",
            )
            print(f"wrote {OUTPUT.relative_to(OUTPUT.parents[1])}")
        finally:
            await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
