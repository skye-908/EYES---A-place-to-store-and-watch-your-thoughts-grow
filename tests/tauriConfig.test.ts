import { describe, expect, it } from 'vitest';
import conf from '../src-tauri/tauri.conf.json';

describe('tauri.conf.json', () => {
  it('gives no plugin settings (the plugins used take none: the app would close at once on start)', () => {
    expect((conf as { plugins?: Record<string, unknown> }).plugins ?? {}).toEqual({});
  });
});
