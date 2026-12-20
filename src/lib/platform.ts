// Small bridge between the web build and the Tauri (Windows / Android) shell.

export const isTauri = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export async function saveTextFile(fileName: string, text: string, ext: 'json' | 'md'): Promise<boolean> {
  if (isTauri()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeTextFile } = await import('@tauri-apps/plugin-fs');
    const path = await save({
      defaultPath: fileName,
      filters: [{ name: ext === 'json' ? 'EYES 備份' : 'Markdown', extensions: [ext] }],
    });
    if (!path) return false;
    await writeTextFile(path, text);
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
    const path = await open({ multiple: false, filters: [{ name: 'EYES 備份', extensions: [ext] }] });
    if (!path || Array.isArray(path)) return null;
    return readTextFile(path);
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
export async function saveBinaryFile(fileName: string, data: ArrayBuffer, mime: string): Promise<boolean> {
  if (isTauri()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeFile } = await import('@tauri-apps/plugin-fs');
    const path = await save({ defaultPath: fileName });
    if (!path) return false;
    await writeFile(path, new Uint8Array(data));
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

export function safeFileName(name: string): string {
  return (name || '未命名').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80);
}
