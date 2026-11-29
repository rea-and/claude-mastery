// One sync round trip against the cloud copy, independent of the DOM and of how requests are carried
// (browser fetch on the web, native bridge on the mac). Unit-tested in core/tests with a simulated server.
//
// meta = { base, etag } is persisted by the caller. Invariant: `base` is exactly the document the cloud held at
// version `etag`. We only move the pair forward after a successful GET-with-no-upload-needed or a successful PUT,
// so an interrupted sync can always be repeated safely.
import { merge, deepEqual, snapshot } from './sync-merge.js';

export const DOC_APP = 'claude-mastery';
export const DOC_VERSION = 1;

export class SyncError extends Error {
  constructor(code, message, extra) { super(message || code); this.code = code; Object.assign(this, extra); }
}

const fail = res => {
  if (res.status === 401) return new SyncError('signin', 'Sign in again to sync');
  if (res.status === 413) return new SyncError('quota', 'Cloud storage is full', { body: res.json });
  if (res.status === 0) return new SyncError('offline', 'Offline');
  return new SyncError('http', `Sync failed (HTTP ${res.status})`);
};
const clone = o => JSON.parse(JSON.stringify(o));

/**
 * @param {object} o
 * @param {(method:string, opts:{headers?:object, body?:string}) => Promise<{status:number, etag?:string, json?:any}>} o.request
 * @param {() => object} o.read       current local synced data (deep copy)
 * @param {(merged:object) => void} o.apply  synchronously replaces the local synced data
 * @param {{base?:object, etag?:string}} o.meta  persisted sync metadata (mutated on success)
 * @returns {Promise<{pulled:boolean, pushed:boolean}>}
 */
export async function syncOnce({ request, read, apply, meta, now = Date.now }) {
  let pulled = false;
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await request('GET', { headers: meta.etag ? { 'If-None-Match': meta.etag } : {} });
    let remote, remoteEtag;
    if (res.status === 304 && meta.base) { remote = meta.base; remoteEtag = meta.etag; }
    else if (res.status === 200) {
      const doc = res.json;
      if (!doc || doc.app !== DOC_APP) throw new SyncError('http', 'Unexpected cloud document');
      if (doc.v > DOC_VERSION) throw new SyncError('newer', 'The cloud copy was written by a newer version of the app. Update the app to keep syncing.');
      remote = doc.data || {}; remoteEtag = res.etag;
    } else if (res.status === 404 || res.status === 304) {
      // No cloud copy (first sync, or it was deleted): treat as a first sync, so nothing local is ever deleted.
      remote = null; remoteEtag = null; meta.base = null; meta.etag = null;
    } else throw fail(res);

    // Everything from here to the upload is synchronous, so edits made while we were waiting on the network
    // are part of `local` and can't be overwritten by `apply`.
    const local = read();
    const merged = merge(meta.base || {}, local, remote || {});
    const changed = !deepEqual(local, merged);
    if (changed) { apply(merged); pulled = true; }

    if (remote && deepEqual(merged, remote)) { meta.base = clone(merged); meta.etag = remoteEtag; return { pulled, pushed: false }; }

    const put = await request('PUT', {
      headers: { 'Content-Type': 'application/json', ...(remoteEtag ? { 'If-Match': remoteEtag } : { 'If-None-Match': '*' }) },
      body: JSON.stringify({ app: DOC_APP, v: DOC_VERSION, updated: now(), data: merged }),
    });
    if (put.status === 200 || put.status === 201) { meta.base = clone(merged); meta.etag = put.etag; return { pulled, pushed: true }; }
    if (put.status === 412) continue; // someone else wrote in between: re-read and merge again
    throw fail(put);
  }
  throw new SyncError('conflict', 'Uploads keep being refused (HTTP 412). Another device may be syncing; if this persists, a proxy in between may be altering ETags. Will retry');
}

export { snapshot };
