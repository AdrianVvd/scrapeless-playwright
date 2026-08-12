/**
 * Build a Scrapeless Scraping Browser CDP endpoint.
 *
 * A cloud browser session is addressed by URL — no SDK required and no local
 * Chromium download. Playwright connects over CDP exactly as it would to a
 * locally launched browser started with --remote-debugging-port.
 */

const BROWSER_ENDPOINT = 'wss://browser.scrapeless.com/browser';

export const DEFAULT_SESSION_TTL = 300;
export const DEFAULT_PROXY_COUNTRY = 'US';

export function apiKey() {
  const key = process.env.SCRAPELESS_API_KEY || process.env.SCRAPELESS_KEY;
  if (!key) {
    throw new Error(
      'SCRAPELESS_API_KEY is not set. Get a key at ' +
        'https://app.scrapeless.com/passport/register and see .env.example',
    );
  }
  return key;
}

/**
 * CDP WebSocket URL for a fresh cloud browser session.
 * @param {{sessionTtl?: number, proxyCountry?: string}} options
 *   sessionTtl   seconds the session stays alive; it is torn down after this
 *   proxyCountry ISO country code for the residential egress IP
 */
export function browserWsUrl({ sessionTtl = DEFAULT_SESSION_TTL, proxyCountry = DEFAULT_PROXY_COUNTRY } = {}) {
  const query = new URLSearchParams({
    token: apiKey(),
    session_ttl: String(sessionTtl),
    proxy_country: proxyCountry,
  });
  return `${BROWSER_ENDPOINT}?${query}`;
}

/** Safe to print or log — never log the raw URL, it carries the key. */
export const redacted = (url) => url.replaceAll(apiKey(), '***');
