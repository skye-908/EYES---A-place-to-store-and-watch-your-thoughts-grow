// Sync between devices through a shared folder (Google Drive's app folder).
//
// Each device uploads what changed on it as a small compressed batch
// (b_<device>_<time>.json.gz) and downloads the batches of the other devices,
// merging them like a backup import (field by field, newest wins, deletions
// kept). Attachments are stored once each (f_<file id>). Nothing is ever
// overwritten in the folder, so two devices syncing at once cannot lose data.

import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import { db, getMeta, setMeta } from '../db/db';
import { importRecords, type ImportRecords } from '../db/backup';
import type { EyesFile } from '../db/schema';
import { newId } from '../lib/id';
import { getDeviceId } from '../db/repo';

export interface RemoteFile {
  id: string;
  name: string;
}

/** The shared folder. */
export interface RemoteStore {
  list(prefix: string): Promise<RemoteFile[]>;
  read(id: string): Promise<ArrayBuffer>;
  write(name: string, data: Uint8Array, mime: string): Promise<RemoteFile>;
}

type FileMeta = Omit<EyesFile, 'data'>;

interface Batch extends ImportRecords {
  v: 1;
  device: string;
  at: number;
  files: FileMeta[];
}

interface SyncState {
  /** Local changes up to this time are uploaded. */
  watermark: number;
  /** Batches already merged (their names). */
  seen: string[];
  /** Attachments already in the folder. */
  blobsUp: string[];
  /** Attachments other devices have that this one still has to download. */
  blobsDown: FileMeta[];
}

export interface SyncResult {
  pulled: number;
  pushed: number;
  filesUp: number;
  filesDown: number;
}

export type SyncProgress = (phase: 'pull' | 'push' | 'files', done: number, total: number) => void;

const STATE_KEY = 'sync.state';
/** Changes made this close before the last upload are sent again (writes in flight). */
const OVERLAP_MS = 3000;

/** This device's id for sync (one per database, so tests can run two "devices"). */
export async function syncDeviceId(): Promise<string> {
  let id = await getMeta<string | null>('sync.device', null);
  if (!id) {
    id = newId('dev').replace(/[^a-zA-Z0-9]/g, '');
    await setMeta('sync.device', id);
  }
  return id;
}

async function loadState(): Promise<SyncState> {
  return { watermark: 0, seen: [], blobsUp: [], blobsDown: [], ...(await getMeta<Partial<SyncState>>(STATE_KEY, {})) };
}
const saveState = (s: SyncState) => setMeta(STATE_KEY, s);

/** Forget what was synced (signing in to another account starts over). */
export async function resetSyncState(): Promise<void> {
  await setMeta(STATE_KEY, null);
}

const batchTime = (name: string) => Number(name.split('_')[2]?.split('.')[0]) || 0;

export async function syncOnce(store: RemoteStore, onProgress: SyncProgress = () => {}): Promise<SyncResult> {
  const device = await syncDeviceId();
  const state = await loadState();
  const result: SyncResult = { pulled: 0, pushed: 0, filesUp: 0, filesDown: 0 };

  // 1. Download and merge the other devices' new batches, oldest first.
  const seen = new Set(state.seen);
  const incoming = (await store.list('b_'))
    .filter((f) => !seen.has(f.name) && !f.name.startsWith(`b_${device}_`))
    .sort((a, b) => batchTime(a.name) - batchTime(b.name));
  for (let i = 0; i < incoming.length; i++) {
    onProgress('pull', i, incoming.length);
    const f = incoming[i];
    const batch = JSON.parse(strFromU8(gunzipSync(new Uint8Array(await store.read(f.id))))) as Batch;
    await importRecords(batch, [], () => new ArrayBuffer(0));
    for (const m of batch.files ?? []) {
      const local = await db.files.get(m.id);
      if (local && local.updatedAt >= m.updatedAt) continue;
      // A deleted attachment needs no bytes; the others are downloaded below.
      if (m.deletedAt) await db.files.put({ ...m, data: new ArrayBuffer(0) });
      else state.blobsDown.push(m);
    }
    state.seen.push(f.name);
    result.pulled++;
    await saveState(state);
  }

  // 2. Upload what changed here since the last upload.
  const since = state.watermark - OVERLAP_MS;
  const localDevice = await getDeviceId();
  const startedAt = Date.now();
  const changed = <T extends { updatedAt: number }>(rows: T[]) => rows.filter((r) => r.updatedAt > since);
  const files: FileMeta[] = [];
  await db.files.where('updatedAt').above(since).each((f) => {
    const { data: _d, ...meta } = f;
    files.push(meta);
  });
  const batch: Batch = {
    v: 1,
    device,
    at: startedAt,
    spaces: changed(await db.spaces.toArray()),
    types: await db.types.where('updatedAt').above(since).toArray(),
    relations: await db.relations.where('updatedAt').above(since).toArray(),
    widgets: await db.widgets.where('updatedAt').above(since).toArray(),
    // Objects another device changed last came from the folder: no need to send them back.
    objects: (await db.objects.where('updatedAt').above(since).toArray()).filter((o) => !o.device || o.device === localDevice),
    files,
  };
  const count = batch.spaces.length + batch.types.length + batch.relations.length + batch.widgets.length + batch.objects.length + files.length;
  if (count) {
    onProgress('push', 0, 1);
    const name = `b_${device}_${startedAt}.json.gz`;
    await store.write(name, gzipSync(strToU8(JSON.stringify(batch)), { level: 6 }), 'application/gzip');
    state.seen.push(name);
    result.pushed = count;
  }
  state.watermark = startedAt;
  await saveState(state);

  // 3. Attachments: upload the ones the folder does not have, download the ones this device lacks.
  const remoteBlobs = new Map((await store.list('f_')).map((f) => [f.name, f]));
  const up = new Set(state.blobsUp);
  for (const name of remoteBlobs.keys()) up.add(name.slice(2));
  const toUpload: string[] = [];
  await db.files.toCollection().primaryKeys((keys) => {
    for (const k of keys as string[]) if (!up.has(k)) toUpload.push(k);
  });
  const want = state.blobsDown.filter((m) => remoteBlobs.has(`f_${m.id}`));
  const total = toUpload.length + want.length;
  let done = 0;
  for (const id of toUpload) {
    onProgress('files', done++, total);
    const f = await db.files.get(id);
    if (!f || f.deletedAt || !f.data?.byteLength) {
      up.add(id);
      continue;
    }
    await store.write(`f_${id}`, new Uint8Array(f.data), f.mime || 'application/octet-stream');
    up.add(id);
    result.filesUp++;
    state.blobsUp = [...up];
    await saveState(state);
  }
  state.blobsUp = [...up];
  for (const m of want) {
    onProgress('files', done++, total);
    const data = await store.read(remoteBlobs.get(`f_${m.id}`)!.id);
    await db.transaction('rw', db.files, async () => {
      const local = await db.files.get(m.id);
      if (!local || local.updatedAt <= m.updatedAt) await db.files.put({ ...m, data });
    });
    state.blobsDown = state.blobsDown.filter((x) => x !== m);
    result.filesDown++;
    await saveState(state);
  }
  onProgress('files', total, total);
  return result;
}
