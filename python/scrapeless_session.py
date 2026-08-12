"""Build a Scrapeless Scraping Browser CDP endpoint.

A cloud browser session is addressed by URL — there is no SDK requirement and no
local Chromium download. Playwright connects to it over CDP exactly as it would
to a locally launched browser started with --remote-debugging-port.
"""

from __future__ import annotations

import os
from urllib.parse import urlencode

BROWSER_ENDPOINT = "wss://browser.scrapeless.com/browser"

DEFAULT_SESSION_TTL = 300
DEFAULT_PROXY_COUNTRY = "US"


def api_key() -> str:
    key = os.environ.get("SCRAPELESS_API_KEY") or os.environ.get("SCRAPELESS_KEY")
    if not key:
        raise SystemExit(
            "SCRAPELESS_API_KEY is not set. Get a key at "
            "https://app.scrapeless.com/passport/register and see .env.example"
        )
    return key


def browser_ws_url(session_ttl: int = DEFAULT_SESSION_TTL, proxy_country: str = DEFAULT_PROXY_COUNTRY) -> str:
    """Return the CDP WebSocket URL for a fresh cloud browser session.

    session_ttl   seconds the session stays alive; it is torn down after this
    proxy_country ISO country code for the residential egress IP
    """
    query = urlencode({
        "token": api_key(),
        "session_ttl": session_ttl,
        "proxy_country": proxy_country,
    })
    return f"{BROWSER_ENDPOINT}?{query}"


def redacted(url: str) -> str:
    """Safe to print or log — never put the raw URL in output, it carries the key."""
    return url.replace(api_key(), "***")
