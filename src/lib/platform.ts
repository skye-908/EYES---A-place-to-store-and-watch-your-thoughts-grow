import { tx } from '../i18n';
// Small bridge between the web build and the Tauri (Windows / Android) shell.

/**
 * Holding a finger on something does something of its own (drag, select, a menu): phones and
 * tablets. Not on a computer, also one with a touch screen: there a block is dragged by its
 * handle, and Windows makes a right click of a held finger.
 */
export const holdWorks = (): boolean => window.matchMedia('(pointer: coarse)').matches && !/Windows NT/.test(navigator.userAgent);

export const isTauri = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export async function saveTextFile(fileName: string, text: string, ext: 'json' | 'md', progress?: (done: number) => void): Promise<boolean> {
  if (isTauri()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeTextFile } = await import('@tauri-apps/plugin-fs');
    const path = await save({
      defaultPath: fileName,
      filters: [{ name: ext === 'json' ? tx('EYES 備份') : 'Markdown', extensions: [ext] }],
    });
    if (!path) return false;
    if (onAndroid()) await writeInChunks(path, text, progress);
    else await writeTextFile(path, text);
    return true;
  }
  const blob = new Blob([text], { type: ext === 'json' ? 'application/json' : 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

export async function openTextFile(ext: 'json'): Promise<string | null> {
  if (isTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const { readTextFile } = await import('@tauri-apps/plugin-fs');
    const path = await open({ multiple: false, filters: [{ name: tx('EYES 備份'), extensions: [ext] }] });
    if (!path || Array.isArray(path)) return null;
    return onAndroid() ? readInChunks(path) : readTextFile(path);
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = `.${ext},application/json`;
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      f.text().then(resolve, () => resolve(null));
    };
    input.click();
  });
}

export interface PickedFile {
  name: string;
  mime: string;
  data: ArrayBuffer;
}

/** What kind of file to offer in the picker. */
export type PickKind = 'image' | 'video' | 'audio' | 'any';
const PICK_EXT: Record<Exclude<PickKind, 'any'>, string[]> = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif'],
  video: ['mp4', 'webm', 'mov', 'm4v'],
  audio: ['mp3', 'm4a', 'wav', 'ogg', 'flac', 'aac'],
};

/** Let the user pick one or more files of any type and read their bytes. */
export async function openBinaryFiles(kind: PickKind = 'any'): Promise<PickedFile[]> {
  if (isTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const { readFile } = await import('@tauri-apps/plugin-fs');
    const { mimeFromName } = await import('./files');
    const picked = await open({
      multiple: true,
      filters: kind === 'any' ? undefined : [{ name: kind, extensions: PICK_EXT[kind] }],
    });
    const paths = picked ? (Array.isArray(picked) ? picked : [picked]) : [];
    const out: PickedFile[] = [];
    for (const p of paths) {
      const bytes = await readFile(p);
      const name = decodeURIComponent(p.split(/[\\/]/).pop() || 'file');
      out.push({ name, mime: mimeFromName(name), data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer });
    }
    return out;
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (kind !== 'any') input.accept = `${kind}/*`;
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      const { mimeFromName } = await import('./files');
      resolve(await Promise.all(files.map(async (f) => ({ name: f.name, mime: f.type || mimeFromName(f.name), data: await f.arrayBuffer() }))));
    };
    input.click();
  });
}

/** Save bytes to a file the user chooses (or download them in a browser). */
export async function saveBinaryFile(fileName: string, data: ArrayBuffer | Blob, mime: string): Promise<boolean> {
  if (isTauri()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeFile } = await import('@tauri-apps/plugin-fs');
    const path = await save({ defaultPath: fileName });
    if (!path) return false;
    await writeFile(path, new Uint8Array(data instanceof Blob ? await data.arrayBuffer() : data));
    return true;
  }
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

/** Save a file that may be large (a .zip with a space's pictures). */
export async function saveBlob(fileName: string, blob: Blob, progress?: (done: number) => void): Promise<boolean> {
  if (!isTauri() || !onAndroid()) return saveBinaryFile(fileName, isTauri() ? await blob.arrayBuffer() : blob, blob.type);
  const { save } = await import('@tauri-apps/plugin-dialog');
  const path = await save({ defaultPath: fileName });
  if (!path) return false;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('bigfile_open_write', { path });
  try {
    for (let i = 0; i < blob.size; i += PIECE) {
      await invoke('bigfile_write_bytes', { base64: await base64Of(blob.slice(i, i + PIECE)) });
      progress?.(Math.min(1, (i + PIECE) / blob.size));
    }
  } finally {
    await invoke('bigfile_close_write');
  }
  return true;
}

const base64Of = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^[^,]*,/, ''));
    r.onerror = () => reject(r.error ?? new Error('read'));
    r.readAsDataURL(blob);
  });

export function safeFileName(name: string): string {
  return (name || tx('未命名')).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80);
}

const onAndroid = () => /android/i.test(navigator.userAgent);

// On Android the page and the app talk through a JSON bridge where bytes go as a
// list of numbers each: a backup with its pictures (tens of MB) in one call was
// too big ("Invalid array length"), and in byte pieces far too slow. There the
// text goes in pieces as text, to a file the app keeps open (src-tauri/src/bigfile.rs).
const PIECE = 1024 * 1024; // characters

/** Where to cut `text` near `at` without splitting a character (a surrogate pair). */
function cutAt(text: string, at: number): number {
  if (at >= text.length) return text.length;
  const c = text.charCodeAt(at - 1);
  return c >= 0xd800 && c <= 0xdbff ? at - 1 : at;
}

export async function writeInChunks(path: string, text: string, progress?: (done: number) => void): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('bigfile_open_write', { path });
  try {
    for (let i = 0; i < text.length; ) {
      const end = cutAt(text, i + PIECE);
      await invoke('bigfile_write', { text: text.slice(i, end) });
      i = end;
      progress?.(i / text.length);
    }
  } finally {
    await invoke('bigfile_close_write');
  }
}

export async function readInChunks(path: string): Promise<string> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('bigfile_open_read', { path });
  const parts: string[] = [];
  for (;;) {
    const piece = await invoke<string | null>('bigfile_read');
    if (piece == null) break;
    parts.push(piece);
  }
  return parts.join('');
}
