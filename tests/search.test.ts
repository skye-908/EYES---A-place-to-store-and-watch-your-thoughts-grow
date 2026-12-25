import { describe, expect, it } from 'vitest';
import type { EyesObject } from '../src/db/schema';
import { beginSearch, searchObjects } from '../src/lib/query';
import { htmlToText, parsedText } from '../src/lib/sanitize';

const page = (id: string, name: string, text: string) => ({ id, name, blocks: [{ id: `${id}b`, type: 'text', text }], relations: {}, lastOpenedAt: 0 }) as unknown as EyesObject;

describe('搜尋', () => {
  it('the quick text is what a parser reads', () => {
    for (const html of [
      '一般文字',
      ' 前後 ',
      'a &amp; b &lt;c&gt; &quot;d&quot;&nbsp;&#39;',
      '&amp;lt;',
      '向前<span data-color="yellow">聚集</span><b>敵<i>人</i></b>',
      '一<br>二<br/>三',
      '<a href="https://x.y/?a=1&amp;b=2>3" target="_blank" rel="noopener noreferrer">連結</a>',
      '<span data-mention="s:1" class="mention" contenteditable="false">@頁</span>',
      '1 < 2 & 3 &copy; &copy &#x4e00; &ampx R&D',
      '<div>塊</div><!-- 註 -->尾',
      "<b class='q'>單引號</b>",
      'a\r\nb',
      '<b',
    ])
      expect(htmlToText(html), html).toBe(parsedText(html.replace(/<br\s*\/?>/gi, '\n')));
  });
  it('in slices it finds the same, and stops when told', async () => {
    const all = Array.from({ length: 300 }, (_, i) => page(`p${i}`, `頁 ${i}`, i % 3 ? '其他' : `<b>氣流</b>屬性 ${i}`));
    const at = searchObjects(all, '氣流屬性', 40);
    expect(at).toHaveLength(40);
    const ids = at.map((h) => h.obj.id);
    let clock = 0;
    const real = performance.now;
    performance.now = () => (clock += 100); // every slice is over after one page
    try {
      const search = beginSearch(all, '氣流屬性', 40);
      expect(search.hits).toBeNull();
      expect((await search.rest(() => false))!.map((h) => h.obj.id)).toEqual(ids);
      expect(await beginSearch(all, '氣流屬性', 40).rest(() => true)).toBeNull();
    } finally {
      performance.now = real;
    }
    expect(beginSearch(all.slice(0, 3), '氣流屬性', 40).hits).toHaveLength(1);
  });
});
