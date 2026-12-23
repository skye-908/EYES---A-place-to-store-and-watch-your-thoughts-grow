import { describe, expect, it } from 'vitest';
import { sharedContent } from '../src/db/shared';

const make = (text: string, subject = '', files: { name: string; mime: string; size: number }[] = []) => sharedContent({ text, subject, files });

describe('what a share becomes', () => {
  it('a link with its title is a bookmark', () => {
    const r = make('有趣的文章\nhttps://www.example.com/a?b=1&c=2');
    expect(r.name).toBe('有趣的文章');
    expect(r.url).toBe('https://www.example.com/a?b=1&c=2');
    expect(r.blocks).toMatchObject([{ type: 'bookmark', text: '有趣的文章' }]);
    expect(make('https://www.example.com/x').name).toBe('example.com');
    expect(make('看這個 https://example.com/x', '標題').blocks[0]).toMatchObject({ text: '標題', desc: '看這個' });
  });
  it('text is a page, a line per block, its links still links and nothing else HTML', () => {
    const r = make('第一行 <b>x</b>\r\n\r\n看 https://a.example/1 和 https://b.example/2。');
    expect(r.name).toBe('第一行 <b>x</b>');
    expect(r.url).toBeUndefined();
    expect(r.blocks.map((b) => b.text)).toEqual([
      '第一行 &lt;b&gt;x&lt;/b&gt;',
      '看 <a href="https://a.example/1">https://a.example/1</a> 和 <a href="https://b.example/2">https://b.example/2</a>。',
    ]);
  });
  it('files are named by their text, else by the first file', () => {
    const f = [{ name: '草圖.png', mime: 'image/png', size: 3 }];
    expect(make('', '', f)).toMatchObject({ name: '草圖', blocks: [] });
    expect(make('角色設計', '', f).name).toBe('角色設計');
  });
});
