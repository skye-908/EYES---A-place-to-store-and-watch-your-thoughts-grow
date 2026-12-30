// Unzip an Anytype or Notion export, reporting progress as the bytes are read.
import { Unzip, UnzipInflate } from 'fflate';
import type { ZipEntry } from './anytype';
import { tx } from '../i18n';

export interface InputFile {
  name: string;
  data: ArrayBuffer;
}

const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b;

function concat(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0];
  const out = new Uint8Array(chunks.reduce((a, c) => a + c.length, 0));
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

/** A name in UTF-8 whose zip does not say so (it was read a byte at a time). */
export function trueName(name: string): string {
  // eslint-disable-next-line no-control-regex
  if (!/[\x80-\xff]/.test(name) || /[^\x00-\xff]/.test(name)) return name;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(name, (c) => c.charCodeAt(0)));
  } catch {
    return name;
  }
}

/** Unzip one archive; `onBytes` gets the number of compressed bytes read so far. */
function unzipBytes(bytes: Uint8Array, name: string, onBytes: (n: number) => void): ZipEntry[] {
  const out: ZipEntry[] = [];
  let error: Error | null = null;
  const uz = new Unzip((file) => {
    const chunks: Uint8Array[] = [];
    file.ondata = (err, data, final) => {
      if (err) {
        error = err;
        return;
      }
      chunks.push(data);
      if (final) out.push({ path: trueName(file.name), data: concat(chunks) });
    };
    file.start();
  });
  uz.register(UnzipInflate);
  const CHUNK = 1 << 20;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    uz.push(bytes.subarray(i, Math.min(bytes.length, i + CHUNK)), i + CHUNK >= bytes.length);
    onBytes(Math.min(bytes.length, i + CHUNK));
    if (error) throw new Error(tx('無法解壓縮 {0}：{1}', name, (error as Error).message));
  }
  return out;
}

/** The files of an export: unzipped when a zip was picked (also zips inside it). */
export function readExportSync(files: InputFile[], onProgress: (done: number, total: number) => void = () => {}): ZipEntry[] {
  const total = files.reduce((a, f) => a + f.data.byteLength, 0) || 1;
  let base = 0;
  const out: ZipEntry[] = [];
  for (const f of files) {
    const bytes = new Uint8Array(f.data);
    if (isZip(bytes)) {
      for (const e of unzipBytes(bytes, f.name, (n) => onProgress(base + n, total))) {
        // Anytype zips each space separately when several are exported; Notion zips its export in parts.
        if (/\.zip$/i.test(e.path) && isZip(e.data)) out.push(...unzipBytes(e.data, e.path, () => {}));
        else out.push(e);
      }
    } else out.push({ path: f.name, data: bytes });
    base += bytes.length;
    onProgress(base, total);
  }
  return out;
}
