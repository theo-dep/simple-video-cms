// Target of the e2e suite: the public tunnelpp tunnel exposing the local dev server (same value as
// playwright.config.js; E2E_BASE_URL overrides it in CI).
export const baseURL = process.env.E2E_BASE_URL || 'https://video.tunnel.ouyoka.dev';
