const $ = (id) => document.getElementById(id);

/**
 * Cached references to the elements the feed reads and writes.
 * @type {Record<string, HTMLElement>}
 */
export const dom = {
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

/**
 * Creates a span with a class name and text content.
 * @param {string} className
 * @param {string} text
 * @returns {HTMLSpanElement}
 */
export function span(className, text) {
  const node = document.createElement("span");
  node.className = className;
  node.textContent = text;
  return node;
}

/**
 * Updates the live connection indicator.
 * @param {"connecting" | "live" | "offline"} mode
 * @param {string} text
 * @returns {void}
 */
export function setStatus(mode, text) {
  dom.status.dataset.state = mode;
  dom.statusText.textContent = text;
}

/**
 * Shows the retryable error banner.
 * @param {string} message
 * @returns {void}
 */
export function showError(message) {
  dom.errorText.textContent = message;
  dom.error.hidden = false;
}

/**
 * Hides the error banner.
 * @returns {void}
 */
export function hideError() {
  dom.error.hidden = true;
}
