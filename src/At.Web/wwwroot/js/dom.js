const $ = (id) => document.getElementById(id);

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

export function span(className, text) {
  const node = document.createElement("span");
  node.className = className;
  node.textContent = text;
  return node;
}

export function setStatus(mode, text) {
  dom.status.dataset.state = mode;
  dom.statusText.textContent = text;
}

export function showError(message) {
  dom.errorText.textContent = message;
  dom.error.hidden = false;
}

export function hideError() {
  dom.error.hidden = true;
}
