import { CONFIG } from "./config.js";
import { dom, span } from "./dom.js";
import { state } from "./state.js";
import { relativeTime, truncate } from "./format.js";
import { blobUrl, resolveRepository, resolveSubjectHandle } from "./atproto.js";
import { httpUrl, linkFor, summarize, tangledUrl } from "./feed.js";

/** @typedef {import("./feed.js").EventMeta} EventMeta */

/**
 * Appends a row to the feed and updates the archive counters.
 * @param {Object} options
 * @param {EventMeta} options.meta
 * @param {string | null | undefined} [options.operation]
 * @param {number | null | undefined} [options.timeMs]
 * @param {string | null | undefined} [options.text]
 * @param {string | null | undefined} [options.href]
 * @param {"live" | "archive" | "repo"} options.source Where the row came from; live rows go on top.
 * @returns {HTMLLIElement} The created row.
 */
export function appendEvent({ meta, operation, timeMs, text, href, source }) {
  const item = document.createElement("li");
  item.className = `event event--${meta.type}`;

  const time = document.createElement("time");
  time.className = "event__time";

  if (timeMs) {
    time.dateTime = new Date(timeMs).toISOString();
    time.dataset.ts = String(timeMs);
    time.textContent = relativeTime(timeMs);
  }

  const body = document.createElement("div");
  body.className = "event__body";

  const head = document.createElement("p");
  head.className = "event__head";

  const arrow = span("event__arrow", "→");
  arrow.setAttribute("aria-hidden", "true");

  head.append(arrow, span("event__label", meta.label));

  if (operation && operation !== "create") {
    head.append(span("event__op", operation));
  }

  body.append(head);

  if (text) {
    const content = truncate(text, 280);

    if (href) {
      const link = document.createElement("a");
      link.className = "event__text";
      link.href = href;
      link.target = "_blank";
      link.rel = "noreferrer noopener";
      link.textContent = content;

      body.append(link);
    } else {
      body.append(span("event__text", content));
    }
  }

  item.append(time, body);

  if (source === "live") {
    dom.feed.prepend(item);
  } else {
    dom.feed.append(item);
  }

  trimFeed();

  dom.empty.hidden = true;

  return item;
}

/**
 * Renders one commit event, enriching it asynchronously where needed.
 * @param {Object} options
 * @param {string | undefined} options.did The repository the record belongs to.
 * @param {EventMeta} options.meta
 * @param {string | null | undefined} options.operation
 * @param {object | null | undefined} options.record
 * @param {string | undefined} options.rkey
 * @param {number | null} options.timeMs
 * @param {"live" | "archive" | "repo"} options.source
 * @returns {void}
 */
export function renderRecord({ did, meta, operation, record, rkey, timeMs, source }) {
  const summary = summarize(record, meta);
  const href = operation === "delete" ? null : linkFor(record, rkey, meta);

  const item = appendEvent({
    meta,
    operation,
    timeMs,
    text: operation === "delete" && !summary ? `deleted ${meta.label}` : summary,
    href,
    source,
  });

  if (meta.type === "follow" && record?.subject) {
    resolveSubjectHandle(record.subject).then((handle) => {
      if (!handle) {
        return;
      }

      const text = item.querySelector(".event__text");

      if (!text) {
        return;
      }

      text.textContent = `followed @${handle}`;

      if (text.tagName === "A") {
        text.href = `https://bsky.app/profile/${handle}`;
      }
    });
  }

  if (meta.type === "repository" && !record?.name && record?.repo) {
    resolveRepository(record.repo).then((repo) => {
      if (!repo) {
        return;
      }

      const body = item.querySelector(".event__body");

      if (!body) {
        return;
      }

      const link = document.createElement("a");
      link.className = "event__text";
      link.href = tangledUrl(repo.name);
      link.target = "_blank";
      link.rel = "noreferrer noopener";
      link.textContent = [repo.name, repo.description].filter(Boolean).join(": ");

      const existing = body.querySelector(".event__text");

      if (existing) {
        existing.replaceWith(link);
      } else {
        body.append(link);
      }
    });
  }

  if (meta.type === "post" && record?.embed) {
    renderPostMedia(item, record.embed, did);
  }
}

/**
 * Renders images, video, or an external thumbnail from a post embed.
 * @param {HTMLLIElement} item
 * @param {object} embed
 * @param {string | undefined} did
 * @returns {void}
 */
function renderPostMedia(item, embed, did) {
  if (embed?.$type === "app.bsky.embed.recordWithMedia") {
    renderPostMedia(item, embed.media, did);
    return;
  }

  const body = item.querySelector(".event__body");

  if (!body) {
    return;
  }

  const media = document.createElement("div");
  media.className = "event__media";

  if (embed?.$type === "app.bsky.embed.images") {
    const images = embed.images ?? [];

    if (images.length > 1) {
      media.classList.add("event__media--multiple");
    }

    for (const image of images) {
      const src = blobUrl(did, image.image);

      if (!src) {
        continue;
      }

      const img = document.createElement("img");
      img.src = src;
      img.alt = image.alt ?? "";
      img.loading = "lazy";
      img.decoding = "async";
      media.append(img);
    }
  } else if (embed?.$type === "app.bsky.embed.video") {
    const src = blobUrl(did, embed.video);

    if (!src) {
      return;
    }

    const video = document.createElement("video");
    video.src = src;
    video.controls = true;
    video.preload = "metadata";
    video.setAttribute("aria-label", embed.alt ?? "Attached video");
    media.append(video);
  } else if (embed?.$type === "app.bsky.embed.external") {
    const external = embed.external;
    const src = blobUrl(did, external?.thumb);

    if (!src) {
      return;
    }

    const img = document.createElement("img");
    img.src = src;
    img.alt = external?.title ?? "";
    img.loading = "lazy";
    img.decoding = "async";

    const href = httpUrl(external?.uri);

    if (href) {
      const link = document.createElement("a");
      link.href = href;
      link.target = "_blank";
      link.rel = "noreferrer noopener";
      link.append(img);
      media.append(link);
    } else {
      media.append(img);
    }
  } else {
    return;
  }

  if (media.childElementCount > 0) {
    body.append(media);
  }
}

/**
 * Renders an identity or account notice.
 * @param {string} label
 * @param {string} text
 * @param {number} timeMs
 * @param {"live" | "archive"} [source]
 * @returns {void}
 */
export function renderSystem(label, text, timeMs, source = "live") {
  appendEvent({
    meta: { type: "other", label },
    operation: null,
    timeMs,
    text,
    href: null,
    source,
  });
}

/**
 * Drops the oldest rows once the feed exceeds its configured size.
 * @returns {void}
 */
export function trimFeed() {
  while (dom.feed.children.length > CONFIG.maxEvents) {
    dom.feed.lastElementChild.remove();
  }
}

/**
 * Increments the archive counters for a newly arrived event.
 * @param {string | null} collection The record collection, or `null` for identity events.
 * @returns {void}
 */
export function count(collection) {
  state.counts.events += 1;

  if (collection === "app.bsky.feed.post") {
    state.counts.posts += 1;
  }

  if (collection === "site.standard.document") {
    state.counts.documents += 1;
  }

  renderCounts();
}

/**
 * Paints the counters from the current state.
 * @returns {void}
 */
export function renderCounts() {
  dom.countEvents.textContent = state.counts.events;
  dom.countPosts.textContent = state.counts.posts;
  dom.countDocuments.textContent = state.counts.documents;
}

/**
 * Replaces the counters with totals from the archive.
 * @param {{events?: number, posts?: number, documents?: number}} counts
 * @returns {void}
 */
export function setCounts(counts) {
  state.counts.events = counts.events ?? 0;
  state.counts.posts = counts.posts ?? 0;
  state.counts.documents = counts.documents ?? 0;
  renderCounts();
}
