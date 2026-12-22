import assert from "node:assert/strict";
import test from "node:test";
import { describe, eventKey, linkFor, summarize } from "../../src/At.Web/wwwroot/js/feed.js";
import { state } from "../../src/At.Web/wwwroot/js/state.js";

test("describe maps known collections", () => {
  assert.deepEqual(describe("app.bsky.feed.post"), { type: "post", label: "post" });
  assert.deepEqual(describe("place.stream.livestream"), { type: "livestream", label: "livestream" });
  assert.deepEqual(describe("sh.tangled.repo"), { type: "repository", label: "repository" });
  assert.deepEqual(describe("network.cosmik.card"), { type: "card", label: "card" });
});

test("describe skips noisy collections", () => {
  assert.equal(describe("place.stream.chat.message"), null);
  assert.equal(describe("app.bsky.feed.threadgate"), null);
});

test("describe labels unknown collections by app", () => {
  assert.deepEqual(describe("place.stream.broadcast.origin"), {
    type: "other",
    label: "streamplace origin",
  });
});

test("summarize covers apps and generic fallbacks", () => {
  assert.equal(summarize({ text: "hello" }, { type: "post" }), "hello");
  assert.equal(summarize({ name: "repo", description: "desc" }, { type: "repository" }), "repo: desc");
  assert.equal(
    summarize({ content: { url: "https://x.test", metadata: { title: "Title" } } }, { type: "card" }),
    "Title",
  );
  assert.equal(
    summarize({ source: "https://a", target: "https://b" }, { type: "connection" }),
    "https://a → https://b",
  );
  assert.equal(summarize({ url: "https://x" }, { type: "other" }), "https://x");
});

test("linkFor builds post, repository, and media links", () => {
  state.handle = "stevanfreeborn.com";

  assert.equal(linkFor({}, "3kabc", { type: "post" }), "https://bsky.app/profile/stevanfreeborn.com/post/3kabc");
  assert.equal(
    linkFor({ name: "my repo" }, "x", { type: "repository" }),
    "https://tangled.org/@stevanfreeborn.com/my%20repo",
  );
  assert.equal(linkFor({ content: { url: "https://example.com" } }, "x", { type: "card" }), "https://example.com");
  assert.equal(linkFor({ source: "https://a" }, "x", { type: "connection" }), "https://a");
  assert.equal(linkFor({ url: "https://fallback" }, "x", { type: "other" }), "https://fallback");
});

test("eventKey dedupes commits and identity events", () => {
  assert.equal(
    eventKey({
      time_us: 5,
      kind: "commit",
      commit: { collection: "app.bsky.feed.post", rkey: "a", rev: "r1" },
    }),
    "app.bsky.feed.post/a/r1",
  );
  assert.equal(eventKey({ time_us: 5, kind: "identity" }), "identity:5");
});
