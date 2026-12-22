import { describe, expect, it, vi } from 'vitest';

// A file the fake plugin keeps in memory, written and read in pieces as on Android.
let stored = new Uint8Array(0);
let calls = 0;
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: { data: number[] }) => {
    expect(cmd).toBe('plugin:fs|write');
    expect(Array.isArray(args.data)).toBe(true); // a plain list (what Android's IPC can carry)
    expect(args.data.length).toBeLessThanOrEqual(512 * 1024);
    calls++;
    const next = new Uint8Array(stored.length + args.data.length);
    next.set(stored);
    next.set(args.data, stored.length);
    stored = next;
    return args.data.length;
  },
}));
vi.mock('@tauri-apps/plugin-fs', () => ({
  open: async (_path: string, opts: { write?: boolean }) => {
    let at = 0;
    if (opts.write) stored = new Uint8Array(0);
    return {
      rid: 1,
      close: async () => undefined,
      read: async (buf: Uint8Array) => {
        const n = Math.min(buf.length, stored.length - at);
        buf.set(stored.subarray(at, at + n));
        at += n;
        return n === 0 ? null : n;
      },
    };
  },
}));

describe('big files on Android, in pieces', () => {
  it('writes and reads back a multi-MB backup exactly, Chinese text across piece borders included', async () => {
    const { writeInChunks, readInChunks } = await import('../src/lib/platform');
    const text = JSON.stringify({ pages: Array.from({ length: 30000 }, (_, i) => ({ name: `能力評估報告 ${i}`, body: '【無形之手·必死合約】'.repeat(5) })) });
    const bytes = new TextEncoder().encode(text);
    expect(bytes.length).toBeGreaterThan(2 * 1024 * 1024);
    await writeInChunks('content://x', bytes);
    expect(calls).toBe(Math.ceil(bytes.length / (512 * 1024)));
    let diff = -1;
    for (let i = 0; i < bytes.length && diff < 0; i++) if (stored[i] !== bytes[i]) diff = i;
    expect(diff, `first difference at ${diff}: ${stored[diff]} vs ${bytes[diff]}`).toBe(-1);
    expect(stored.length).toBe(bytes.length);
    expect(await readInChunks('content://x')).toBe(text);
  });
});
