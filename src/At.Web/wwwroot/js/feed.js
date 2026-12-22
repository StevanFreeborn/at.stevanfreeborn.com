import { parseAtUri } from "./atproto.js";
import { APP_NAMES } from "./config.js";
import { shortenDid } from "./format.js";
import { state } from "./state.js";

/**
 * How an event should be labelled and styled in the feed.
 * @typedef {Object} EventMeta
 * @property {string} type Short name used for the row class.
 * @property {string} label Human-readable label.
 */

/**
 * Maps a record collection to its feed presentation.
 * @param {string} collection The record NSID.
 * @returns {EventMeta | null} `null` for collections we deliberately hide.
 */
export function describe(collection) {
  switch (collection) {
    case "app.bsky.feed.post":
      return { type: "post", label: "post" };
    case "site.standard.document":
      return { type: "document", label: "journal entry" };
    case "site.standard.publication":
      return { type: "document", label: "publication" };
    case "app.bsky.actor.profile":
      return { type: "profile", label: "profile" };
    case "app.bsky.graph.follow":
      return { type: "follow", label: "follow" };
    case "app.bsky.feed.like":
      return { type: "like", label: "like" };
    case "app.bsky.feed.repost":
      return { type: "repost", label: "repost" };
    case "place.stream.livestream":
      return { type: "livestream", label: "livestream" };
    case "sh.tangled.repo":
    case "org.tangled.repo.declaration":
      return { type: "repository", label: "repository" };
    case "app.bsky.actor.link":
      return { type: "link", label: "link" };
    case "network.cosmik.card":
      return { type: "card", label: "card" };
    case "network.cosmik.collection":
      return { type: "collection", label: "collection" };
    case "network.cosmik.collectionLink":
      return { type: "collection-link", label: "collection link" };
    case "network.cosmik.connection":
      return { type: "connection", label: "connection" };
    case "network.cosmik.follow":
      return { type: "follow", label: "follow" };
    case "app.bsky.feed.threadgate":
    case "org.tangled.key.sshKey":
    case "place.stream.chat.message":
    case "place.stream.key":
    case "sh.tangled.publicKey":
      return null;
    default:
      return { type: "other", label: `${appName(collection)} ${collection.split(".").pop() ?? "record"}` };
  }
}

/**
 * Extracts the most useful text from a record for its feed row.
 * @param {object | null | undefined} record
 * @param {EventMeta} meta
 * @returns {string | null}
 */
export function summarize(record, meta) {
  if (!record) {
    return null;
  }

  switch (meta.type) {
    case "post":
      return record.text || "(empty post)";
    case "document":
      return record.title || record.name || record.description || record.path || record.url || null;
    case "profile":
      return record.displayName || record.description || "profile updated";
    case "follow":
      return record.subject ? `followed ${shortenDid(record.subject)}` : null;
    case "like": {
      const target = parseAtUri(record.subject?.uri);
      return target ? `liked ${targetLabel(target.collection)}` : null;
    }
    case "repost": {
      const target = parseAtUri(record.subject?.uri);
      return target ? `reposted ${targetLabel(target.collection)}` : null;
    }
    case "livestream":
      return record.title || null;
    case "repository":
      return (
        [record.name, record.description].filter(Boolean).join(": ") || (record.repo ? shortenDid(record.repo) : null)
      );
    case "link":
      return [record.title, record.url].filter(Boolean).join(" → ") || null;
    case "card":
      return record.content?.metadata?.title || record.content?.url || null;
    case "collection":
      return record.name || null;
    case "collection-link":
      return "added a card to a collection";
    case "connection":
      return [record.source, record.target].filter(Boolean).join(" → ") || null;
    default:
      return record.text || record.title || record.name || record.description || record.url || null;
  }
}

/**
 * Describes a record collection referenced by a like or repost.
 * @param {string} collection
 * @returns {string}
 */
export function targetLabel(collection) {
  switch (collection) {
    case "app.bsky.feed.post":
      return "a post";
    case "app.bsky.feed.repost":
      return "a repost";
    default:
      return "a record";
  }
}

/**
 * Derives the owning app's display name from a collection NSID.
 * @param {string} collection
 * @returns {string}
 */
export function appName(collection) {
  const namespace = collection.split(".").slice(0, 2).join(".");
  return APP_NAMES[namespace] ?? namespace;
}

/**
 * Returns the value when it is an HTTP(S) URL.
 * @param {unknown} value
 * @returns {string | null}
 */
export function httpUrl(value) {
  return typeof value === "string" && /^https?:\/\//i.test(value) ? value : null;
}

/**
 * Builds the public Tangled URL for a repository.
 * @param {string} name
 * @returns {string}
 */
export function tangledUrl(name) {
  return `https://tangled.org/@${state.handle}/${encodeURIComponent(name)}`;
}

/**
 * Picks the best external link for a record.
 * @param {object | null | undefined} record
 * @param {string | undefined} rkey
 * @param {EventMeta} meta
 * @returns {string | null}
 */
export function linkFor(record, rkey, meta) {
  if (meta.type === "post" && rkey) {
    return `https://bsky.app/profile/${state.handle}/post/${rkey}`;
  }

  if (meta.type === "document" && record) {
    const target = record.path ?? record.url;

    if (target) {
      if (/^https?:\/\//i.test(target)) return target;
      const path = target.startsWith("/") ? target : `/${target}`;
      return `https://blog.stevanfreeborn.com${path}`;
    }
  }

  if (meta.type === "like" || meta.type === "repost") {
    const target = parseAtUri(record?.subject?.uri);

    if (target?.collection === "app.bsky.feed.post") {
      return `https://bsky.app/profile/${target.repo}/post/${target.rkey}`;
    }

    return null;
  }

  if (meta.type === "follow" && record?.subject) {
    return `https://bsky.app/profile/${record.subject}`;
  }

  if (meta.type === "profile") {
    return `https://bsky.app/profile/${state.handle}`;
  }

  if (meta.type === "repository" && record?.name) {
    return tangledUrl(record.name);
  }

  if (meta.type === "card") {
    return httpUrl(record?.content?.url);
  }

  if (meta.type === "connection") {
    return httpUrl(record?.source);
  }

  return httpUrl(record?.url);
}

/**
 * Builds the dedupe key for a stream event.
 * @param {object} event A Jetstream event.
 * @returns {string}
 */
export function eventKey(event) {
  const commit = event.commit;

  if (commit) {
    return `${commit.collection}/${commit.rkey}/${commit.rev}`;
  }

  return `${event.kind}:${event.time_us}`;
}
