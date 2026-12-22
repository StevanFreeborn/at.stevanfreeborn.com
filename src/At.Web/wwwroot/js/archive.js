import { CONFIG } from "./config.js";

/**
 * A page of archived events and the metadata shown alongside them.
 * @typedef {Object} ArchiveSnapshot
 * @property {{id: number, event: object}[]} events Newest first.
 * @property {{events: number, posts: number, documents: number} | null} counts
 * @property {number | null} cursor The archive cursor, if one was returned.
 */

/**
 * Fetches the most recent archived events from the backend.
 * @returns {Promise<ArchiveSnapshot | null>} `null` when the archive is unavailable.
 */
export async function fetchArchive() {
  try {
    const response = await fetch(`${CONFIG.archiveUrl}/api/events?limit=${CONFIG.archiveLimit}`, {
      headers: { accept: "application/json" },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();

    return {
      events: Array.isArray(data.events) ? data.events : [],
      counts: data.counts ?? null,
      cursor: Number.isFinite(data.cursor) ? data.cursor : null,
    };
  } catch (error) {
    console.info("[at] archive unavailable:", error?.message ?? error);
    return null;
  }
}
