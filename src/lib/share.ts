// Share to EYES: what other Android apps shared, fetched through the bridge that
// scripts/android-share.mjs adds to MainActivity (which keeps each share until it is
// taken here). Elsewhere a no-op.
import { fromBase64 } from './files';

export interface Share {
  id: string;
  at: number;
  subject: string;
  text: string;
  files: { name: string; mime: string; size: number }[];
  /** Files that could not be read, or were too big. */
  skipped: number;
}

interface Bridge {
  check(): void;
  read(id: string, index: number, offset: number): void;
  done(id: string): void;
}
type Host = {
  EyesShare?: Bridge;
  __eyesShare?: (list: Share[]) => void;
  __eyesSharePart?: (id: string, index: number, offset: number, data: string | null) => void;
};
const host = () => window as unknown as Host;

const waiting = new Map<string, (data: string | null) => void>();

/** `take` gets each share once; when it is kept (resolved), Android drops its copy. Returns how to stop. */
export function onShares(take: (share: Share) => Promise<void>, failed: () => void): () => void {
  const bridge = host().EyesShare;
  if (!bridge) return () => undefined;
  const seen = new Set<string>();
  let queue = Promise.resolve();
  host().__eyesSharePart = (id, index, offset, data) => {
    const key = `${id}/${index}/${offset}`;
    waiting.get(key)?.(data);
    waiting.delete(key);
  };
  host().__eyesShare = (list) => {
    for (const s of list) {
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      queue = queue
        .then(() => take(s))
        .then(() => bridge.done(s.id))
        .catch(failed); // still kept by Android: tried again when the app next starts
    }
  };
  bridge.check();
  return () => {
    delete host().__eyesShare;
  };
}

/** A shared file's bytes, fetched piece by piece. */
export async function readShared(share: Share, index: number): Promise<ArrayBuffer> {
  const out = new Uint8Array(share.files[index].size);
  for (let offset = 0; offset < out.length; ) {
    const data = await new Promise<string | null>((resolve) => {
      waiting.set(`${share.id}/${index}/${offset}`, resolve);
      host().EyesShare!.read(share.id, index, offset);
    });
    const bytes = data ? new Uint8Array(fromBase64(data)) : null;
    if (!bytes?.length) throw new Error('The shared file could not be read.');
    out.set(bytes, offset);
    offset += bytes.length;
  }
  return out.buffer;
}
