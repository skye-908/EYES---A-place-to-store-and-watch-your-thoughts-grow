import { describe, expect, it, vi } from 'vitest';

// The app side (src-tauri/src/bigfile.rs) as a fake: one file, written in text
// pieces and read back in byte pieces cut anywhere (whole characters handed back).
let stored = new Uint8Array(0);
let readAt = 0;
let rest = new Uint8Array(0);
const pieces: string[] = [];
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args?: { text?: string }) => {
    switch (cmd) {
      case 'bigfile_open_write':
        stored = new Uint8Array(0);
        return null;
      case 'bigfile_write': {
        pieces.push(args!.text!);
        // A JSON string over the bridge: a lone half of a surrogate pair would not survive.
        expect(/[\ud800-\udbff]$|^[\udc00-\udfff]/.test(args!.text!)).toBe(false);
        const add = new TextEncoder().encode(args!.text!);
        const next = new Uint8Array(stored.length + add.length);
        next.set(stored);
        next.set(add, stored.length);
        stored = next;
        return null;
      }
      case 'bigfile_close_write':
        return null;
      case 'bigfile_open_read':
        readAt = 0;
        rest = new Uint8Array(0);
        return null;
      case 'bigfile_read': {
        const n = Math.min(777_777, stored.length - readAt);
        const buf = new Uint8Array(rest.length + n);
        buf.set(rest);
        buf.set(stored.subarray(readAt, readAt + n), rest.length);
        readAt += n;
        if (!buf.length) return null;
        let valid = buf.length;
        while (valid > 0 && (buf[valid - 1] & 0xc0) === 0x80) valid--; // continuation bytes
        if (valid > 0 && buf[valid - 1] >= 0xc0) {
          const need = buf[valid - 1] >= 0xf0 ? 4 : buf[valid - 1] >= 0xe0 ? 3 : 2;
          if (buf.length - (valid - 1) < need) valid--;
          else valid = buf.length;
        } else valid = buf.length;
        rest = buf.slice(valid);
        return new TextDecoder().decode(buf.subarray(0, valid));
      }
    }
    throw new Error(cmd);
  },
}));

describe('big files on Android, in text pieces', () => {
  it('writes and reads back a multi-MB backup exactly: Chinese, emoji across piece borders', async () => {
    const { writeInChunks, readInChunks } = await import('../src/lib/platform');
    const text = JSON.stringify({ pages: Array.from({ length: 60000 }, (_, i) => ({ name: `能力評估報告 ${i} 😀`, body: '【無形之手·必死合約】🎲'.repeat(3) })) });
    expect(text.length).toBeGreaterThan(3 * 1024 * 1024);
    const seen: number[] = [];
    await writeInChunks('content://x', text, (d) => seen.push(d));
    expect(pieces.length).toBeGreaterThan(2);
    expect(pieces.join('')).toBe(text);
    expect(seen.at(-1)).toBe(1);
    expect(await readInChunks('content://x')).toBe(text);
  });
});
