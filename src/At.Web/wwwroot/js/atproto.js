import { CONFIG } from "./config.js";

/**
 * A parsed `at://` record URI.
 * @typedef {Object} AtUri
 * @property {string} repo The DID or handle of the repository.
 * @property {string} collection The NSID of the record collection.
 * @property {string} rkey The record key within the collection.
 */

/**
 * Parses an `at://` URI into its parts.
 * @param {unknown} uri
 * @returns {AtUri | null} `null` when the value is not a complete record URI.
 */
export function parseAtUri(uri) {
  if (typeof uri !== "string" || !uri.startsWith("at://")) {
    return null;
  }

  const [repo, collection, rkey] = uri.slice("at://".length).split("/");
  return repo && collection && rkey ? { repo, collection, rkey } : null;
}

/** @type {Map<string, Promise<string | null>>} */
const handleCache = new Map();

/**
 * Resolves a DID to its current handle through the public AppView.
 * Results are cached per DID for the lifetime of the page.
 * @param {string} did
 * @returns {Promise<string | null>}
 */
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

/**
 * Repository metadata resolved from a Tangled repo manifest.
 * @typedef {Object} RepositoryInfo
 * @property {string} name
 * @property {string | null} description
 */

/** @type {Map<string, Promise<RepositoryInfo | null>>} */
const repoCache = new Map();

/**
 * Resolves a Tangled repo DID to its manifest so we can show its name and
 * description. The DID document points at the repo's PDS, which stores an
 * `org.tangled.repo.manifest` record with the human-readable details.
 * Results are cached per DID.
 * @param {string} did
 * @returns {Promise<RepositoryInfo | null>}
 */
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

/**
 * Resolves a handle to its DID through the public AppView.
 * @param {string} handle
 * @returns {Promise<string>}
 * @throws {Error} When the handle cannot be resolved.
 */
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

/**
 * Builds the public PDS URL for a blob attached to a record.
 * @param {string | undefined} did The repository that owns the blob.
 * @param {unknown} blob A blob reference from a record (`{ ref: { $link } }`).
 * @returns {string | null}
 */
export function blobUrl(did, blob) {
  const cid = blob?.ref?.$link;

  if (!did || !cid) {
    return null;
  }

  return `${CONFIG.pdsUrl}/xrpc/com.atproto.sync.getBlob?did=${encodeURIComponent(did)}&cid=${encodeURIComponent(cid)}`;
}
