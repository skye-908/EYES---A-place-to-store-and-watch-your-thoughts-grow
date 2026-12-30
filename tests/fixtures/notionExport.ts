// Made-up Notion exports, written the way Notion writes them.
import { strToU8, zipSync } from 'fflate';

export const ID = (n: number) => n.toString(16).padStart(32, '0');
const uuid = (n: number) => ID(n).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');
export const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);

export const P = {
  world: `世界觀 ${ID(1)}`,
  city: `世界觀 ${ID(1)}/霧港 ${ID(2)}`,
  chars: `世界觀 ${ID(1)}/角色 ${ID(3)}`,
  lin: `世界觀 ${ID(1)}/角色 ${ID(3)}/林默 ${ID(4)}`,
  yu: `世界觀 ${ID(1)}/角色 ${ID(3)}/雨森 ${ID(5)}`,
  todo: `待辦筆記 ${ID(6)}`,
  read: `待辦筆記 ${ID(6)}/讀書 ${ID(7)}/挪威的森林 ${ID(8)}`,
};

const page = (id: number, title: string, body: string, head = '', icon = '') =>
  `<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"/><title>${title}</title><style>
/* cspell:disable */ .x > p { color: red } </style></head><body><article id="${uuid(id)}" class="page sans"><header>${icon ? `<div class="page-header-icon undefined"><span class="icon">${icon}</span></div>` : ''}<h1 class="page-title">${title}</h1><p class="page-description"></p>${head}</header><div class="page-body">${body}</div></article><span class="sans" style="font-size:14px;padding-top:2em"></span></body></html>`;
const row = (type: string, name: string, td: string) =>
  `<tr class="property-row property-row-${type}"><th><span class="icon property-icon"><svg role="graphics-symbol" viewBox="0 0 16 16" class="x"><path d="M1"></path></svg></span>${name}</th><td>${td}</td></tr>`;
const props = (...rows: string[]) => `<table class="properties"><tbody>${rows.join('')}</tbody></table>`;
const pick = (c: string, label: string) => `<span class="selected-value select-value-color-${c}">${label}</span>`;

const worldBody = [
  `<p id="${uuid(100)}">故事從 <strong>這裡</strong> 開始，見 <a href="${enc(`${P.city}.html`)}">霧港</a>。<mark class="highlight-red">紅</mark><mark class="highlight-yellow_background">黃底</mark> <span style="border-bottom:0.05em solid">底線</span> <a href="https://example.org/a?b=1&amp;c=2">外部</a></p>`,
  `<h2 id="${uuid(101)}" class="block-color-blue">第一章</h2>`,
  `<ul id="${uuid(102)}" class="bulleted_list"><li style="list-style-type:disc">甲<ul id="${uuid(103)}" class="bulleted_list"><li style="list-style-type:circle">甲之一</li></ul></li></ul>`,
  `<ol type="1" id="${uuid(104)}" class="numbered_list" start="1"><li>先</li></ol>`,
  `<ul id="${uuid(105)}" class="to-do-list"><li><div class="checkbox checkbox-on"></div><span class="to-do-children-checked">寫大綱<div class="indented"><p id="${uuid(106)}">補充</p></div></span></li></ul>`,
  `<ul id="${uuid(107)}" class="toggle"><li><details open=""><summary>秘密</summary><p id="${uuid(108)}" class="">藏起來的字</p></details></li></ul>`,
  `<blockquote id="${uuid(109)}" class="">引言<br/>第二行</blockquote>`,
  `<figure class="block-color-gray_background callout" style="white-space:pre-wrap;display:flex" id="${uuid(110)}"><div style="font-size:1.5em"><span class="icon">⚠️</span></div><div style="width:100%">注意 <em>這裡</em></div></figure>`,
  `<hr id="${uuid(111)}"/>`,
  `<pre id="${uuid(112)}" class="code"><code class="language-JavaScript">const a = 1 &lt; 2;\nlet b;</code></pre>`,
  `<figure id="${uuid(113)}" class="image"><a href="${enc(`${P.world}/map.png`)}"><img style="width:354px" src="${enc(`${P.world}/map.png`)}"/></a><figcaption>地圖</figcaption></figure>`,
  `<figure id="${uuid(114)}"><a href="https://example.org/" class="bookmark source"><div class="bookmark-info"><div class="bookmark-text"><div class="bookmark-title">範例</div><div class="bookmark-description">說明</div></div><div class="bookmark-href"><img src="https://example.org/i.ico" class="icon bookmark-icon"/>https://example.org/</div></div></a></figure>`,
  `<figure id="${uuid(115)}" class="link-to-page"><a href="${enc(`${P.city}.html`)}"><span class="icon">🌫️</span>霧港</a></figure>`,
  `<div id="${uuid(116)}" class="column-list"><div id="${uuid(117)}" style="width:25%" class="column"><p id="${uuid(118)}">左</p></div><div id="${uuid(119)}" style="width:75%" class="column"><p id="${uuid(120)}">右</p></div></div>`,
  `<figure id="${uuid(121)}" class="equation"><style>.katex{}</style><div class="equation-container"><span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>x</mi></mrow><annotation encoding="application/x-tex">x^2</annotation></semantics></math></span></span></div></figure>`,
  `<table id="${uuid(122)}" class="simple-table"><tbody><tr id="${uuid(123)}"><th id="a" class="simple-table-header-color simple-table-header">名</th><th id="b" class="simple-table-header-color simple-table-header">值</th></tr><tr id="${uuid(124)}"><td id="a">A</td><td id="b"><strong>1</strong></td></tr></tbody></table>`,
  `<figure id="${uuid(125)}"><div class="source"><a href="https://www.youtube.com/watch?v=abcdefghijk">https://www.youtube.com/watch?v=abcdefghijk</a></div></figure>`,
  `<nav id="${uuid(126)}" class="block-color-gray table_of_contents"><div class="table_of_contents-item"><a class="table_of_contents-link" href="#x">第一章</a></div></nav>`,
  `<figure id="${uuid(127)}" class="link-to-page"><a href="${enc(`${P.chars}.html`)}"><span class="icon">👥</span>角色</a></figure>`,
].join('');

const heads = (...names: string[]) => `<thead><tr>${names.map((n) => `<th><span class="icon property-icon"><svg class="x"></svg></span>${n}</th>`).join('')}</tr></thead>`;
const charsTable = `<table class="collection-content">${heads('Name', '陣營', '標籤', '年齡', '生日', '存活', '搭檔')}<tbody><tr id="${uuid(4)}"><td class="cell-title"><a href="${enc(`${P.lin}.html`)}">林默</a></td><td class="cell-a">${pick('blue', '守望')}</td><td class="cell-b"></td><td class="cell-c">24</td><td class="cell-d"></td><td class="cell-e"></td><td class="cell-f"></td></tr><tr id="${uuid(5)}"><td class="cell-title"><a href="${enc(`${P.yu}.html`)}">雨森</a></td><td class="cell-a"></td><td class="cell-b"></td><td class="cell-c"></td><td class="cell-d"></td><td class="cell-e"></td><td class="cell-f"></td></tr></tbody></table>`;
const readTable = (id: number, body = true) =>
  `<div id="${uuid(id)}" class="collection-content"><h4 class="collection-title">讀書</h4><table class="collection-content">${heads('Name', 'Status')}<tbody>${body ? `<tr id="${uuid(8)}"><td class="cell-title"><a href="${enc(`${P.read}.html`)}">挪威的森林</a></td><td class="cell-s"><span class="status-value select-value-color-green"><div class="status-dot"></div>Done</span></td></tr>` : ''}</tbody></table></div>`;

export const htmlFiles = (): Record<string, Uint8Array> => ({
  'index.html': strToU8(`<html><body><ul><li><a href="${enc(`${P.todo}.html`)}">待辦筆記</a></li><li><a href="${enc(`${P.world}.html`)}">世界觀</a><ul><li><a href="${enc(`${P.city}.html`)}">霧港</a></li></ul></li></ul></body></html>`),
  [`${P.world}.html`]: strToU8(page(1, '世界觀', worldBody, '', '🌍')),
  [`${P.world}/map.png`]: PNG,
  [`${P.city}.html`]: strToU8(page(2, '霧港', `<p id="${uuid(200)}">回到 <a href="${enc(`../${P.world}.html`)}">世界觀</a> &amp; <a href="https://www.notion.so/${ID(4)}?pvs=21">林默</a></p>`)),
  [`${P.chars}.html`]: strToU8(page(3, '角色', charsTable, '', '👥')),
  [`${P.lin}.html`]: strToU8(
    page(
      4,
      '林默',
      `<p id="${uuid(400)}">沉默的人</p>`,
      props(
        row('select', '陣營', pick('blue', '守望')),
        row('multi_select', '標籤', pick('pink', '主角') + pick('gray', '劍')),
        row('number', '年齡', '24'),
        row('date', '生日', '<time>@June 3, 2000 → June 5, 2000</time>'),
        row('checkbox', '存活', '<div class="checkbox checkbox-on"></div>'),
        row('relation', '搭檔', `<a href="${enc(`${P.yu.split('/').pop()}.html`)}">雨森</a>`),
        row('created_time', '建立', '<time>@January 2, 2023 9:30 PM</time>'),
        row('file', '圖', `<a href="${enc(`${P.lin.split('/').pop()}/face.png`)}">face.png</a>`),
      ),
    ),
  ),
  [`${P.lin}/face.png`]: PNG,
  [`${P.yu}.html`]: strToU8(page(5, '雨森', '', props(row('select', '陣營', ''), row('checkbox', '存活', '<div class="checkbox checkbox-off"></div>')))),
  [`${P.todo}.html`]: strToU8(page(6, '待辦筆記', readTable(7) + readTable(77))),
  [`${P.read}.html`]: strToU8(page(8, '挪威的森林', '<p id="p">村上</p>')),
});

export const mdFiles = (): Record<string, Uint8Array> => ({
  [`${P.world}.md`]: strToU8(
    `# 世界觀\n\n故事從 **這裡** 開始，見 [霧港](${enc(`${P.city}.md`)})。\n\n## 第一章\n\n- 甲\n    - 甲之一\n1. 先\n- [x]  寫大綱\n\n<aside>\n⚠️ 注意 *這裡*\n\n</aside>\n\n> 引言\n> 第二行\n\n\`\`\`jsx\nconst a = 1;\n\n# 不是標題\n\`\`\`\n\n![地圖](${enc(`${P.world}/map.png`)})\n\n| 名 | 值 |\n| --- | --- |\n| A | **1** |\n\n---\n\n$$\nx^2\n$$\n\n[霧港](${enc(`${P.city}.md`)})\n\n[角色](${enc(`${P.chars}.csv`)})\n\n[https://example.org/](https://example.org/)\n`,
  ),
  [`${P.world}/map.png`]: PNG,
  [`${P.city}.md`]: strToU8(`# 霧港\n\n海邊\n`),
  [`${P.chars}.csv`]: strToU8('\uFEFFName,陣營\n林默,守望\n'),
  [`${P.chars}_all.csv`]: strToU8(
    `\uFEFFName,陣營,標籤,年齡,生日,存活,搭檔,備註\n林默,守望,"主角, 劍",24,"June 3, 2000",Yes,雨森 (${enc(P.yu)}.md),"第一行\n第二行 ""引號"""\n雨森,守望,主角,,,No,,\n沒有頁面的人,旅人,劍,30,2001/02/03,No,,\n旅人甲,旅人,劍,31,,No,,\n`,
  ),
  [`${P.lin}.md`]: strToU8(`# 林默\n\n陣營: 守望\n標籤: 主角, 劍\n年齡: 24\n生日: June 3, 2000\n存活: Yes\n搭檔: 雨森 (${enc(P.yu.split('/').pop()!)}.md)\n\n沉默的人：不是屬性\n`),
  [`${P.yu}.md`]: strToU8(`# 雨森\n\n陣營: 守望\n標籤: 主角\n存活: No\n`),
});

export const zipOf = (files: Record<string, Uint8Array>): Uint8Array => zipSync(files);
/** As Notion sends it: the export zipped once more. */
export const nestedZip = (files: Record<string, Uint8Array>): Uint8Array => zipSync({ 'ExportBlock-1-Part-1.zip': zipSync(files) });
