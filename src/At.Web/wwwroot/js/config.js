/**
 * Runtime configuration for the feed page.
 * @type {{
 *   handle: string,
 *   appViewUrl: string,
 *   pdsUrl: string,
 *   streamUrl: string,
 *   archiveUrl: string,
 *   archiveLimit: number,
 *   maxEvents: number
 * }}
 */
export const CONFIG = {
  handle: "stevanfreeborn.com",
  appViewUrl: "https://public.api.bsky.app",
  pdsUrl: "https://pds.freeborn.cloud",
  streamUrl: "/api/stream",
  archiveUrl: "",
  archiveLimit: 50,
  maxEvents: 60,
};

/**
 * Friendly display names for AT Protocol app namespaces.
 * @type {Record<string, string>}
 */
export const APP_NAMES = {
  "app.bsky": "bluesky",
  "at.atproto": "atproto",
  "com.germnetwork": "germ",
  "dev.npmx": "npmx",
  "io.atcr": "sailor",
  "network.cosmik": "cosmik",
  "org.tangled": "tangled",
  "place.stream": "streamplace",
  "sh.tangled": "tangled",
  "site.standard": "standard",
  "social.colibri": "colibri",
};

/**
 * Avatar shown when the Bluesky profile image cannot be loaded.
 * @type {string}
 */
export const FALLBACK_AVATAR = "https://github.com/StevanFreeborn.png";
