import { describe, expect, it } from 'vitest';
import windows from '../src-tauri/tauri.windows.conf.json';
import conf from '../src-tauri/tauri.conf.json';

describe('tauri.conf.json', () => {
  it('gives no plugin settings (the plugins used take none: the app would close at once on start)', () => {
    expect((conf as { plugins?: Record<string, unknown> }).plugins ?? {}).toEqual({});
  });
  it('sets up the updater for Windows only', () => {
    expect(Object.keys(windows.plugins)).toEqual(['updater']);
    expect(typeof windows.plugins.updater.pubkey).toBe('string');
  });
});
