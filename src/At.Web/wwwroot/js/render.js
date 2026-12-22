import { CONFIG } from "./config.js";
import { dom, span } from "./dom.js";
import { state } from "./state.js";
import { relativeTime, truncate } from "./format.js";
import { blobUrl, resolveRepository, resolveSubjectHandle } from "./atproto.js";
import { httpUrl, linkFor, summarize, tangledUrl } from "./feed.js";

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

export function trimFeed() {
  while (dom.feed.children.length > CONFIG.maxEvents) {
    dom.feed.lastElementChild.remove();
  }
}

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

export function renderCounts() {
  dom.countEvents.textContent = state.counts.events;
  dom.countPosts.textContent = state.counts.posts;
  dom.countDocuments.textContent = state.counts.documents;
}

export function setCounts(counts) {
  state.counts.events = counts.events ?? 0;
  state.counts.posts = counts.posts ?? 0;
  state.counts.documents = counts.documents ?? 0;
  renderCounts();
}
