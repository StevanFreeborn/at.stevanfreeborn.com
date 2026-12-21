(() => {
  "use strict";

  const CONFIG = {
    handle: "stevanfreeborn.com",
    pdsUrl: "https://pds.freeborn.cloud",
    appViewUrl: "https://public.api.bsky.app",
    jetstreamUrl: "wss://jetstream2.us-east.bsky.network/subscribe",
    preloadCollections: ["app.bsky.feed.post", "site.standard.document"],
    preloadLimit: 3,
    maxEvents: 60,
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
    socket: null,
    reconnectDelay: 1_000,
    reconnectTimer: null,
    reconnectAttempts: 0,
    counts: { events: 0, posts: 0, documents: 0 },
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

  async function preload() {
    dom.feed.querySelectorAll(".event--recent").forEach((node) => node.remove());

    const requests = CONFIG.preloadCollections.map(async (collection) => {
      const url = `${CONFIG.pdsUrl}/xrpc/com.atproto.repo.listRecords?repo=${encodeURIComponent(state.did)}&collection=${encodeURIComponent(collection)}&limit=${CONFIG.preloadLimit}`;
      const response = await fetch(url, { headers: { accept: "application/json" } });

      if (!response.ok) {
        throw new Error(`${collection}: HTTP ${response.status}`);
      }

      const data = await response.json();

      return (data.records ?? []).map((entry) => ({
        collection,
        record: entry.value,
        rkey: entry.uri?.split("/").pop() ?? "",
        timeMs: Date.parse(entry.value?.createdAt ?? entry.value?.publishedAt ?? "") || null,
      }));
    });

    const results = await Promise.allSettled(requests);
    const entries = results
      .flatMap((result) => (result.status === "fulfilled" ? result.value : []))
      .sort((a, b) => (b.timeMs ?? 0) - (a.timeMs ?? 0));

    for (const entry of entries) {
      renderRecord({
        meta: describe(entry.collection),
        operation: null,
        record: entry.record,
        rkey: entry.rkey,
        timeMs: entry.timeMs,
        source: "repo",
      });
    }

    for (const result of results) {
      if (result.status === "rejected") {
        console.info("[at] preload skipped:", result.reason?.message ?? result.reason);
      }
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
      default:
        return { type: "other", label: collection.split(".").pop() ?? "record" };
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
      default:
        return null;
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

    return null;
  }

  function appendEvent({ meta, operation, timeMs, text, href, source }) {
    const item = document.createElement("li");
    item.className = `event event--${meta.type}${source === "repo" ? " event--recent" : ""}`;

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

    if (source === "repo") {
      dom.feed.append(item);
    } else {
      dom.feed.prepend(item);
    }

    trimFeed();

    dom.empty.hidden = true;

    return item;
  }

  function renderRecord({ meta, operation, record, rkey, timeMs, source }) {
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
  }

  function renderSystem(label, text, timeMs) {
    appendEvent({
      meta: { type: "other", label },
      operation: null,
      timeMs,
      text,
      href: null,
      source: "live",
    });
  }

  function trimFeed() {
    while (dom.feed.children.length > CONFIG.maxEvents) {
      dom.feed.lastElementChild.remove();
    }
  }

  function count(meta) {
    state.counts.events += 1;

    if (meta.type === "post") {
      state.counts.posts += 1;
    }

    if (meta.type === "document") {
      state.counts.documents += 1;
    }

    dom.countEvents.textContent = state.counts.events;
    dom.countPosts.textContent = state.counts.posts;
    dom.countDocuments.textContent = state.counts.documents;
  }

  function handleEvent(event) {
    if (Number.isFinite(event.time_us)) {
      state.cursor = event.time_us;
    }

    const timeMs = Number.isFinite(event.time_us) ? event.time_us / 1000 : Date.now();

    if (event.kind === "commit" && event.commit) {
      const { collection, operation, rkey, record } = event.commit;
      const meta = describe(collection);

      renderRecord({ meta, operation, record, rkey, timeMs, source: "live" });

      count(meta);

      return;
    }

    if (event.kind === "identity") {
      const handle = event.identity?.handle;

      renderSystem("identity", handle ? `handle is now @${handle}` : "handle, keys, or PDS changed", timeMs);

      return;
    }

    if (event.kind === "account") {
      const status = event.account?.status ?? "active";

      renderSystem("account", status === "active" ? "account is active" : `account is ${status}`, timeMs);
    }
  }

  function connect() {
    clearTimeout(state.reconnectTimer);

    if (!state.did) {
      return;
    }

    const params = new URLSearchParams({ wantedDids: state.did });

    if (state.cursor) {
      params.set("cursor", String(state.cursor));
    }

    const socket = new WebSocket(`${CONFIG.jetstreamUrl}?${params.toString()}`);
    state.socket = socket;

    setStatus("connecting", "connecting to the firehose…");

    socket.addEventListener("open", () => {
      if (state.socket !== socket) {
        return;
      }

      state.reconnectDelay = 1_000;
      state.reconnectAttempts = 0;

      setStatus("live", "live · listening to the atmosphere");
    });

    socket.addEventListener("message", (message) => {
      if (state.socket !== socket || typeof message.data !== "string") {
        return;
      }

      let event;

      try {
        event = JSON.parse(message.data);
      } catch {
        return;
      }

      handleEvent(event);
    });

    socket.addEventListener("close", () => {
      if (state.socket !== socket) {
        return;
      }

      setStatus("offline", "connection lost · reconnecting…");

      scheduleReconnect();
    });
  }

  function scheduleReconnect() {
    state.reconnectAttempts += 1;

    if (state.reconnectAttempts > 2) {
      state.cursor = null;
    }

    clearTimeout(state.reconnectTimer);

    state.reconnectTimer = setTimeout(connect, state.reconnectDelay);
    state.reconnectDelay = Math.min(state.reconnectDelay * 2, 30_000);
  }

  async function boot() {
    hideError();

    dom.did.textContent = "resolving…";
    dom.did.title = "";

    setStatus("connecting", `finding ${CONFIG.handle} in the atmosphere…`);

    const oldSocket = state.socket;
    state.socket = null;

    oldSocket?.close();

    clearTimeout(state.reconnectTimer);

    state.did = null;
    state.cursor = null;
    state.reconnectAttempts = 0;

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
    preload();
    connect();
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
