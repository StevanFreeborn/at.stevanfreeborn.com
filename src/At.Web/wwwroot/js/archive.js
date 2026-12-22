import { CONFIG } from "./config.js";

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
