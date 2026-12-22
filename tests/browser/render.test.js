import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../src/At.Web/wwwroot/styles.css";

let render;
let feed;

const baseRecord = {
  did: "did:plc:test",
  meta: { type: "post", label: "post" },
  operation: "create",
  timeMs: Date.now(),
  source: "live",
};

beforeAll(async () => {
  document.body.innerHTML = `
    <div class="page">
      <img id="avatar" />
      <span id="stat-followers"></span>
      <span id="stat-posts"></span>
      <code id="did"></code>
      <div id="status" data-state="connecting"><span id="status-text"></span></div>
      <div id="error" hidden><p id="error-text"></p><button id="retry"></button></div>
      <p id="empty"></p>
      <ol id="feed" class="feed"></ol>
      <span id="count-events"></span>
      <span id="count-posts"></span>
      <span id="count-documents"></span>
    </div>
  `;

  render = await import("../../src/At.Web/wwwroot/js/render.js");
  feed = document.getElementById("feed");
});

beforeEach(() => {
  feed.innerHTML = "";
  render.setCounts({ events: 0, posts: 0, documents: 0 });
});

describe("renderRecord", () => {
  it("renders a post with a Bluesky link", () => {
    render.renderRecord({ ...baseRecord, rkey: "3kabc", record: { text: "hello atmosphere" } });

    const row = feed.querySelector(".event");
    expect(row).not.toBeNull();
    expect(row.querySelector(".event__label").textContent).toBe("post");

    const link = row.querySelector(".event__text");
    expect(link.textContent).toBe("hello atmosphere");
    expect(link.getAttribute("href")).toBe("https://bsky.app/profile/stevanfreeborn.com/post/3kabc");
  });

  it("renders every image in an image embed", () => {
    render.renderRecord({
      ...baseRecord,
      rkey: "3kimg",
      record: {
        text: "photos",
        embed: {
          $type: "app.bsky.embed.images",
          images: [
            { image: { ref: { $link: "bafk1" } }, alt: "first" },
            { image: { ref: { $link: "bafk2" } }, alt: "second" },
          ],
        },
      },
    });

    const images = feed.querySelectorAll(".event__media img");
    expect(images.length).toBe(2);
    expect(images[0].getAttribute("alt")).toBe("first");
    expect(images[0].getAttribute("src")).toContain("/xrpc/com.atproto.sync.getBlob");
    expect(images[0].getAttribute("src")).toContain("cid=bafk1");
  });

  it("links an external embed thumbnail to its url", () => {
    render.renderRecord({
      ...baseRecord,
      rkey: "3kext",
      record: {
        text: "",
        embed: {
          $type: "app.bsky.embed.external",
          external: {
            uri: "https://example.com/article",
            title: "Example",
            thumb: { ref: { $link: "bafkthumb" } },
          },
        },
      },
    });

    const link = feed.querySelector(".event__media a");
    expect(link.getAttribute("href")).toBe("https://example.com/article");
    expect(link.querySelector("img").getAttribute("src")).toContain("cid=bafkthumb");
  });

  it("increments the archive counters", () => {
    render.count("app.bsky.feed.post");

    expect(document.getElementById("count-events").textContent).toBe("1");
    expect(document.getElementById("count-posts").textContent).toBe("1");
  });

  it("keeps event metadata inline at phone width", async () => {
    await page.viewport(390, 844);

    render.renderRecord({
      ...baseRecord,
      rkey: "3klayout",
      record: { text: "a post long enough to wrap over several lines on a phone" },
    });

    const time = feed.querySelector(".event__time");
    const label = feed.querySelector(".event__label");

    expect(time.getBoundingClientRect().right).toBeLessThanOrEqual(label.getBoundingClientRect().left);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });
});
