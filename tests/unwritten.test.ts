import { describe, expect, it } from 'vitest';
import type { Block, EyesObject } from '../src/db/schema';
import { missing, type Unwritten } from '../src/db/unwritten';

const line = (text: string): Block => ({ id: 'a', type: 'text', text });
const page = (over: Partial<EyesObject> = {}) => ({ id: 'p', name: '舊', description: '', blocks: [line('港口')], clock: { name: 50, blocks: 90 }, ...over }) as EyesObject;
const typed = (at: number, text: Unwritten['text']): Unwritten => ({ id: 'p', at, text });

describe('words typed as the app went away', () => {
  it('are put back, the latest of each', () => {
    const notes = [typed(100, { name: '月' }), typed(101, { blocks: [line('港口的燈')] }), typed(102, { blocks: [line('港口的燈塔')] })];
    expect(missing(page(), notes)).toEqual({ name: '月', blocks: [line('港口的燈塔')] });
  });
  it('are left alone when they arrived, or were changed later, or the page is gone', () => {
    expect(missing(page(), [typed(100, { blocks: [line('港口')] })])).toBeNull();
    expect(missing(page({ clock: { blocks: 200 } }), [typed(100, { blocks: [line('更早')] })])).toBeNull();
    expect(missing(page({ deletedAt: 5 }), [typed(100, { name: '月' })])).toBeNull();
    expect(missing(page(), [typed(100, { name: '中途' }), typed(101, { name: '舊' })])).toBeNull();
  });
});
