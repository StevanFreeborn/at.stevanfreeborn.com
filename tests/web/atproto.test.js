import assert from "node:assert/strict";
import test from "node:test";
import { parseAtUri } from "../../src/At.Web/wwwroot/js/atproto.js";

test("parseAtUri splits repo, collection, and rkey", () => {
  assert.deepEqual(parseAtUri("at://did:plc:abc/app.bsky.feed.post/3kxyz"), {
    repo: "did:plc:abc",
    collection: "app.bsky.feed.post",
    rkey: "3kxyz",
  });
});

test("parseAtUri rejects malformed values", () => {
  assert.equal(parseAtUri("https://example.com"), null);
  assert.equal(parseAtUri("at://did:plc:abc"), null);
  assert.equal(parseAtUri(null), null);
});
