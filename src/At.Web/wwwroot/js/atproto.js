import { CONFIG } from "./config.js";

export function parseAtUri(uri) {
  if (typeof uri !== "string" || !uri.startsWith("at://")) {
    return null;
  }

  const [repo, collection, rkey] = uri.slice("at://".length).split("/");
  return repo && collection && rkey ? { repo, collection, rkey } : null;
}

const handleCache = new Map();

export async function resolveSubjectHandle(did) {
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

export async function resolveRepository(did) {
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

export async function resolveHandle(handle) {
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

export function blobUrl(did, blob) {
  const cid = blob?.ref?.$link;

  if (!did || !cid) {
    return null;
  }

  return `${CONFIG.pdsUrl}/xrpc/com.atproto.sync.getBlob?did=${encodeURIComponent(did)}&cid=${encodeURIComponent(cid)}`;
}
