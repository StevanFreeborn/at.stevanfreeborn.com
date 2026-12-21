(() => {
  "use strict";

  const CONFIG = {
    handle: "stevanfreeborn.com",
    appViewUrl: "https://public.api.bsky.app",
    pdsUrl: "https://pds.freeborn.cloud",
    streamUrl: "/api/stream",
    archiveUrl: "",
    archiveLimit: 50,
    maxEvents: 60,
  };

  const APP_NAMES = {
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

  const FALLBACK_AVATAR = "https://github.com/StevanFreeborn.png";

  const $ = (id) => document.getElementById(id);

  const dom = {
    avatar: $("avatar"),
    followers: $("stat-followers"),
    posts: $("stat-posts"),
    did: $("did"),
    status: $("status"),
    statusText: $("status-text"),
    error: $("error"),
    errorText: $("error-text"),
    retry: $("retry"),
    empty: $("empty"),
    feed: $("feed"),
    countEvents: $("count-events"),
    countPosts: $("count-posts"),
    countDocuments: $("count-documents"),
  };

  const state = {
    did: null,
    handle: CONFIG.handle.toLowerCase(),
    cursor: null,
    stream: null,
    counts: { events: 0, posts: 0, documents: 0 },
    seen: new Set(),
    seenOrder: [],
  };

  const numberFormat = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

  function span(className, text) {
    const node = document.createElement("span");
    node.className = className;
    node.textContent = text;
    return node;
  }

  function truncate(text, max) {
    const clean = String(text).replace(/\s+/g, " ").trim();
    return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
  }

  function formatNumber(value) {
    return Number.isFinite(value) ? numberFormat.format(value) : "–";
  }

  function shortenDid(did) {
    const [, method, id] = did.split(":");

    if (!method || !id) {
      return did;
    }

    return `did:${method}:${id.slice(0, 8)}…${id.slice(-5)}`;
  }

  function relativeTime(ms) {
    const seconds = Math.max(0, Math.round((Date.now() - ms) / 1000));

    if (seconds < 15) {
      return "just now";
    }

    if (seconds < 60) {
      return `${seconds}s ago`;
    }

    const minutes = Math.floor(seconds / 60);

    if (minutes < 60) {
      return `${minutes}m ago`;
    }

    const hours = Math.floor(minutes / 60);

    if (hours < 24) {
      return `${hours}h ago`;
    }

    const days = Math.floor(hours / 24);

    if (days < 30) {
      return `${days}d ago`;
    }

    return new Date(ms).toLocaleDateString();
  }

  function setStatus(mode, text) {
    dom.status.dataset.state = mode;
    dom.statusText.textContent = text;
  }

  function showError(message) {
    dom.errorText.textContent = message;
    dom.error.hidden = false;
  }

  function hideError() {
    dom.error.hidden = true;
  }

  const handleCache = new Map();

  async function resolveSubjectHandle(did) {
    if (!handleCache.has(did)) {
      handleCache.set(
        did,
        (async () => {
          try {
            const url = `${CONFIG.appViewUrl}/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(did)}`;
            const response = await fetch(url, { headers: { accept: "application/json" } });

            if (!response.ok) {
              return null;
            }

            const profile = await response.json();
            return profile.handle ?? null;
          } catch {
            return null;
          }
        })(),
      );
    }

    return handleCache.get(did);
  }

  const repoCache = new Map();

  async function resolveRepository(did) {
    if (!repoCache.has(did)) {
      repoCache.set(
        did,
        (async () => {
          try {
            const didResponse = await fetch(`https://plc.directory/${did}`, {
              headers: { accept: "application/json" },
            });

            if (!didResponse.ok) {
              return null;
            }

            const didDocument = await didResponse.json();
            const service = (didDocument.service ?? []).find(
              (entry) => typeof entry.id === "string" && entry.id.endsWith("#atproto_pds"),
            );
            const endpoint = service?.serviceEndpoint;

            if (!endpoint) {
              return null;
            }

            const recordResponse = await fetch(
              `${endpoint}/xrpc/com.atproto.repo.getRecord?repo=${encodeURIComponent(did)}&collection=org.tangled.repo.manifest&rkey=self`,
              { headers: { accept: "application/json" } },
            );

            if (!recordResponse.ok) {
              return null;
            }

            const data = await recordResponse.json();
            const manifest = data.value;
            const name = manifest?.declaration?.name;

            if (!name) {
              return null;
            }

            return { name, description: manifest.description ?? null };
          } catch {
            return null;
          }
        })(),
      );
    }

    return repoCache.get(did);
  }

  async function resolveHandle(handle) {
    const url = `${CONFIG.appViewUrl}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`;
    const response = await fetch(url, { headers: { accept: "application/json" } });

    if (!response.ok) {
      throw new Error(`resolveHandle: HTTP ${response.status}`);
    }

    const data = await response.json();

    if (!data.did) {
      throw new Error("resolveHandle: no DID in response");
    }

    return data.did;
  }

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

  async function loadArchive() {
    try {
      const response = await fetch(`${CONFIG.archiveUrl}/api/events?limit=${CONFIG.archiveLimit}`, {
        headers: { accept: "application/json" },
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      const events = Array.isArray(data.events) ? data.events : [];

      // The API returns newest first; appending keeps the newest at the top.
      for (const entry of events) {
        if (entry?.event) {
          handleEvent(entry.event, "archive");
        }
      }

      if (data.counts) {
        setCounts(data.counts);
      }

      const newest = events[0]?.event?.time_us;

      if (Number.isFinite(data.cursor)) {
        state.cursor = data.cursor;
      } else if (Number.isFinite(newest)) {
        state.cursor = newest;
      }

      return true;
    } catch (error) {
      console.info("[at] archive unavailable:", error?.message ?? error);
      return false;
    }
  }

  function describe(collection) {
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

  function summarize(record, meta) {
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

  function parseAtUri(uri) {
    if (typeof uri !== "string" || !uri.startsWith("at://")) {
      return null;
    }

    const [repo, collection, rkey] = uri.slice("at://".length).split("/");
    return repo && collection && rkey ? { repo, collection, rkey } : null;
  }

  function targetLabel(collection) {
    switch (collection) {
      case "app.bsky.feed.post":
        return "a post";
      case "app.bsky.feed.repost":
        return "a repost";
      default:
        return "a record";
    }
  }

  function appName(collection) {
    const namespace = collection.split(".").slice(0, 2).join(".");
    return APP_NAMES[namespace] ?? namespace;
  }

  function httpUrl(value) {
    return typeof value === "string" && /^https?:\/\//i.test(value) ? value : null;
  }

  function tangledUrl(name) {
    return `https://tangled.org/@${state.handle}/${encodeURIComponent(name)}`;
  }

  function linkFor(record, rkey, meta) {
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

  function appendEvent({ meta, operation, timeMs, text, href, source }) {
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

  function renderRecord({ did, meta, operation, record, rkey, timeMs, source }) {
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

  function blobUrl(did, blob) {
    const cid = blob?.ref?.$link;

    if (!did || !cid) {
      return null;
    }

    return `${CONFIG.pdsUrl}/xrpc/com.atproto.sync.getBlob?did=${encodeURIComponent(did)}&cid=${encodeURIComponent(cid)}`;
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

  function renderSystem(label, text, timeMs, source = "live") {
    appendEvent({
      meta: { type: "other", label },
      operation: null,
      timeMs,
      text,
      href: null,
      source,
    });
  }

  function trimFeed() {
    while (dom.feed.children.length > CONFIG.maxEvents) {
      dom.feed.lastElementChild.remove();
    }
  }

  function count(collection) {
    state.counts.events += 1;

    if (collection === "app.bsky.feed.post") {
      state.counts.posts += 1;
    }

    if (collection === "site.standard.document") {
      state.counts.documents += 1;
    }

    renderCounts();
  }

  function renderCounts() {
    dom.countEvents.textContent = state.counts.events;
    dom.countPosts.textContent = state.counts.posts;
    dom.countDocuments.textContent = state.counts.documents;
  }

  function setCounts(counts) {
    state.counts.events = counts.events ?? 0;
    state.counts.posts = counts.posts ?? 0;
    state.counts.documents = counts.documents ?? 0;
    renderCounts();
  }

  function eventKey(event) {
    const commit = event.commit;

    if (commit) {
      return `${commit.collection}/${commit.rkey}/${commit.rev}`;
    }

    return `${event.kind}:${event.time_us}`;
  }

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

  function connectStream() {
    if (state.stream) {
      state.stream.close();
      state.stream = null;
    }

    const url = state.cursor ? `${CONFIG.streamUrl}?cursor=${state.cursor}` : CONFIG.streamUrl;
    const stream = new EventSource(url);
    state.stream = stream;

    setStatus("connecting", "connecting to the stream…");

    stream.addEventListener("open", () => {
      setStatus("live", "live · listening to the atmosphere");
    });

    stream.addEventListener("message", (message) => {
      let event;

      try {
        event = JSON.parse(message.data);
      } catch {
        return;
      }

      handleEvent(event);
    });

    stream.addEventListener("error", () => {
      setStatus("offline", "stream lost · reconnecting…");
    });
  }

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
    connectStream();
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
})();
