import { CONFIG } from "./config.js";

export const state = {
  did: null,
  handle: CONFIG.handle.toLowerCase(),
  cursor: null,
  stream: null,
  counts: { events: 0, posts: 0, documents: 0 },
  seen: new Set(),
  seenOrder: [],
};
