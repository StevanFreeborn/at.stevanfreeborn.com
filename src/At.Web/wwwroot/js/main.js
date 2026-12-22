/**
 * Entry point: resolves the identity, loads the archive, and wires the live
 * stream and DOM listeners together.
 */

import { CONFIG, FALLBACK_AVATAR } from "./config.js";
import { dom, hideError, setStatus, showError } from "./dom.js";
import { state } from "./state.js";
import { formatNumber, relativeTime } from "./format.js";
import { describe, eventKey } from "./feed.js";
import { resolveHandle } from "./atproto.js";
import { fetchArchive } from "./archive.js";
import { count, renderRecord, renderSystem, setCounts } from "./render.js";
import { connectStream } from "./stream.js";

/**
 * Loads the public profile card: follower/post counts and avatar.
 * @returns {Promise<void>}
 */
async function loadProfile() {
  try {
    const url = `${CONFIG.appViewUrl}/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(state.did)}`;
    const response = await fetch(url, { headers: { accept: "application/json" } });

    if (!response.ok) {
      return;
    }

    const profile = await response.json();

    dom.followers.textContent = formatNumber(profile.followersCount);
    dom.posts.textContent = formatNumber(profile.postsCount);

    if (profile.avatar) {
      dom.avatar.src = profile.avatar;
      dom.avatar.alt = `${profile.displayName ?? state.handle} avatar`;
    }
  } catch {
    // Stats are a nice-to-have; the stream still works without them.
  }
}

/**
 * Records an event's dedupe key, keeping a bounded history.
 * @param {object} event A Jetstream event.
 * @returns {boolean} `false` when the event was already seen.
 */
function markSeen(event) {
  const key = eventKey(event);

  if (state.seen.has(key)) {
    return false;
  }

  state.seen.add(key);
  state.seenOrder.push(key);

  if (state.seenOrder.length > 500) {
    state.seen.delete(state.seenOrder.shift());
  }

  return true;
}

/**
 * Applies one archive or live event to the page.
 * @param {object} event A Jetstream event.
 * @param {"live" | "archive"} [source]
 * @returns {void}
 */
function handleEvent(event, source = "live") {
  if (!markSeen(event)) {
    return;
  }

  if (Number.isFinite(event.time_us)) {
    state.cursor = event.time_us;
  }

  const timeMs = Number.isFinite(event.time_us) ? event.time_us / 1000 : Date.now();

  if (event.kind === "commit" && event.commit) {
    const { collection, operation, rkey, record } = event.commit;
    const meta = describe(collection);

    if (meta) {
      renderRecord({ did: event.did, meta, operation, record, rkey, timeMs, source });
    }

    if (source === "live") {
      count(collection);
    }

    return;
  }

  if (event.kind === "identity") {
    const handle = event.identity?.handle;

    renderSystem("identity", handle ? `handle is now @${handle}` : "handle, keys, or PDS changed", timeMs, source);

    if (source === "live") {
      count(null);
    }

    return;
  }

  if (event.kind === "account") {
    const status = event.account?.status ?? "active";

    renderSystem("account", status === "active" ? "account is active" : `account is ${status}`, timeMs, source);

    if (source === "live") {
      count(null);
    }
  }
}

/**
 * Loads the recent archive into the feed and advances the cursor.
 * @returns {Promise<boolean>} Whether the archive was available.
 */
async function loadArchive() {
  const data = await fetchArchive();

  if (!data) {
    return false;
  }

  // The API returns newest first; appending keeps the newest at the top.
  for (const entry of data.events) {
    if (entry?.event) {
      handleEvent(entry.event, "archive");
    }
  }

  if (data.counts) {
    setCounts(data.counts);
  }

  const newest = data.events[0]?.event?.time_us;

  if (data.cursor !== null) {
    state.cursor = data.cursor;
  } else if (Number.isFinite(newest)) {
    state.cursor = newest;
  }

  return true;
}

/**
 * Resolves the configured handle and starts the archive and live stream.
 * @returns {Promise<void>}
 */
async function boot() {
  hideError();

  dom.did.textContent = "resolving…";
  dom.did.title = "";

  setStatus("connecting", `finding ${CONFIG.handle} in the atmosphere…`);

  state.did = null;
  state.cursor = null;

  try {
    state.did = await resolveHandle(CONFIG.handle);
  } catch {
    setStatus("offline", "offline");

    showError("Couldn't resolve the handle. Check the connection and try again.");

    return;
  }

  dom.did.textContent = state.did;
  dom.did.title = state.did;

  loadProfile();
  await loadArchive();
  connectStream(handleEvent);
}

dom.avatar.addEventListener("error", () => {
  if (!dom.avatar.src.includes("StevanFreeborn.png")) {
    dom.avatar.src = FALLBACK_AVATAR;
  }
});

dom.retry.addEventListener("click", boot);

setInterval(() => {
  document.querySelectorAll("time[data-ts]").forEach((node) => {
    node.textContent = relativeTime(Number(node.dataset.ts));
  });
}, 15_000);

boot();
