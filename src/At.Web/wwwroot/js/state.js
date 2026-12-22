import { CONFIG } from "./config.js";

/**
 * Mutable state shared across modules for the lifetime of the page.
 * @type {{
 *   did: string | null,
 *   handle: string,
 *   cursor: number | null,
 *   stream: EventSource | null,
 *   counts: {events: number, posts: number, documents: number},
 *   seen: Set<string>,
 *   seenOrder: string[]
 * }}
 */
export const state = {
  did: null,
  handle: CONFIG.handle.toLowerCase(),
  cursor: null,
  stream: null,
  counts: { events: 0, posts: 0, documents: 0 },
  seen: new Set(),
  seenOrder: [],
};
