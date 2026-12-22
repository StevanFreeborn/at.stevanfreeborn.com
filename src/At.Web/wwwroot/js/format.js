const numberFormat = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

export function truncate(text, max) {
  const clean = String(text).replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function formatNumber(value) {
  return Number.isFinite(value) ? numberFormat.format(value) : "–";
}

export function shortenDid(did) {
  const [, method, id] = did.split(":");

  if (!method || !id) {
    return did;
  }

  return `did:${method}:${id.slice(0, 8)}…${id.slice(-5)}`;
}

export function relativeTime(ms) {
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
