import type { Block, BlockType } from '../../db/schema';
import { newId } from '../../lib/id';
import { tx } from '../../i18n';

export interface SlashItem {
  id: string;
  label: string;
  hint: string;
  icon: string;
  keywords: string;
  /** Block type to turn into; or an action. */
  type?: BlockType;
  action?: 'link' | 'newPage' | 'newMap' | 'inlineSet' | 'newCollection' | 'newSet' | 'mention' | 'relation' | 'progressRelation';
  /** Builds the block to insert, for blocks that start with content. */
  make?: () => Block;
  group: string;
}

const emptyRows = (r: number, c: number) => Array.from({ length: r }, () => Array<string>(c).fill(''));
const columns = (n: number) => () => mkBlock('columns', '', { columns: Array.from({ length: n }, () => [mkBlock()]) });

export const SLASH_ITEMS: SlashItem[] = [
  { id: 'text', type: 'text', label: tx('文字'), hint: tx('一般段落'), icon: 'Aa', keywords: 'text paragraph wenzi', group: tx('文字') },
  { id: 'h1', type: 'h1', label: tx('標題 1'), hint: '#', icon: 'H1', keywords: 'h1 heading title biaoti', group: tx('文字') },
  { id: 'h2', type: 'h2', label: tx('標題 2'), hint: '##', icon: 'H2', keywords: 'h2 heading', group: tx('文字') },
  { id: 'h3', type: 'h3', label: tx('標題 3'), hint: '###', icon: 'H3', keywords: 'h3 heading', group: tx('文字') },
  { id: 'quote', type: 'quote', label: tx('引言'), hint: '"', icon: '❝', keywords: 'quote yinyan', group: tx('文字') },
  { id: 'callout', type: 'callout', label: tx('提示框'), hint: tx('強調內容'), icon: '💡', keywords: 'callout tishi', group: tx('文字') },
  { id: 'code', type: 'code', label: tx('程式碼'), hint: '```', icon: '</>', keywords: 'code chengshi', group: tx('文字') },
  { id: 'todo', type: 'todo', label: tx('待辦'), hint: '[]', icon: '☑', keywords: 'todo checkbox task daiban', group: tx('清單') },
  { id: 'bullet', type: 'bullet', label: tx('項目清單'), hint: '-', icon: '•', keywords: 'bullet list', group: tx('清單') },
  { id: 'numbered', type: 'numbered', label: tx('編號清單'), hint: '1.', icon: '1.', keywords: 'numbered list ordered', group: tx('清單') },
  { id: 'toggle', type: 'toggle', label: tx('折疊'), hint: '>', icon: '▸', keywords: 'toggle fold zhedie', group: tx('清單') },
  { id: 'divider', type: 'divider', label: tx('分隔線'), hint: '---', icon: '—', keywords: 'divider line hr', group: tx('其他') },
  { id: 'table', label: tx('表格'), hint: tx('列與欄'), icon: '⊞', keywords: 'table biaoge grid', group: tx('版面'), make: () => mkBlock('table', '', { rows: emptyRows(3, 3), headerRow: true }) },
  { id: 'columns2', label: tx('兩欄'), hint: tx('並排內容'), icon: '◫', keywords: 'columns layout two liang lan', group: tx('版面'), make: columns(2) },
  { id: 'columns3', label: tx('三欄'), hint: tx('並排內容'), icon: '▥', keywords: 'columns layout three san lan', group: tx('版面'), make: columns(3) },
  { id: 'toc', label: tx('目錄'), hint: tx('列出標題'), icon: '☰', keywords: 'toc table of contents mulu', group: tx('版面'), make: () => mkBlock('toc') },
  { id: 'progress', action: 'progressRelation', label: tx('數字條'), hint: tx('數字條屬性（上下限在屬性設定）'), icon: '▰', keywords: 'progress number bar meter shuzi bili', group: tx('物件') },
  { id: 'recent', label: tx('最近編輯'), hint: tx('最近修改的物件'), icon: '🕘', keywords: 'recent edited zuijin bianji', group: tx('物件'), make: () => mkBlock('recent', '', { limit: 8 }) },
  { id: 'editTodos', label: tx('繼續編輯...'), hint: tx('稍後回來的條目'), icon: '🔖', keywords: 'continue later todo jixu bianji shaohou', group: tx('物件'), make: () => mkBlock('editTodos') },
  { id: 'activity', label: tx('編輯紀錄'), hint: tx('每日編輯條目與字數'), icon: '🗓️', keywords: 'activity heatmap calendar bianji jilu tongji', group: tx('物件'), make: () => mkBlock('activity') },
  { id: 'favorites', label: tx('我的最愛'), hint: tx('加入最愛的物件'), icon: '⭐', keywords: 'favorites star zuiai', group: tx('物件'), make: () => mkBlock('favorites', '', { limit: 8 }) },
  { id: 'image', label: tx('圖片'), hint: tx('上傳或網址'), icon: '🖼', keywords: 'image picture photo tupian', group: tx('媒體'), make: () => mkBlock('file', '', { processor: 'image' }) },
  { id: 'video', label: tx('影片'), hint: tx('上傳或網址'), icon: '🎬', keywords: 'video movie yingpian', group: tx('媒體'), make: () => mkBlock('file', '', { processor: 'video' }) },
  { id: 'audio', label: tx('音訊'), hint: tx('上傳或網址'), icon: '🎵', keywords: 'audio sound music yinxun', group: tx('媒體'), make: () => mkBlock('file', '', { processor: 'audio' }) },
  { id: 'file', label: tx('檔案'), hint: tx('附件'), icon: '📎', keywords: 'file attachment pdf dangan fujian', group: tx('媒體'), make: () => mkBlock('file', '', { processor: 'any' }) },
  { id: 'bookmark', label: tx('書籤'), hint: tx('網址卡片'), icon: '🔖', keywords: 'bookmark url web shuqian', group: tx('媒體'), make: () => mkBlock('bookmark') },
  { id: 'embed', label: tx('嵌入網址'), hint: tx('YouTube、地圖…'), icon: '▶', keywords: 'embed iframe youtube video map qianru', group: tx('媒體'), make: () => mkBlock('embed') },
  { id: 'latex', label: tx('LaTeX 公式'), hint: 'KaTeX', icon: '∑', keywords: 'latex math formula equation katex gongshi', group: tx('進階'), make: () => mkBlock('latex') },
  { id: 'mermaid', label: tx('Mermaid 圖表'), hint: tx('流程圖'), icon: '⧉', keywords: 'mermaid diagram chart flowchart tubiao', group: tx('進階'), make: () => mkBlock('embed', '', { processor: 'mermaid' }) },
  { id: 'link', action: 'link', label: tx('連結到物件'), hint: tx('物件卡片'), icon: '↗', keywords: 'link object page lianjie', group: tx('物件') },
  { id: 'newPage', action: 'newPage', label: tx('新頁面'), hint: tx('建立並連結'), icon: '📄', keywords: 'page new ye', group: tx('物件') },
  { id: 'newMap', action: 'newMap', label: tx('新地圖'), hint: tx('建立並連結'), icon: '🗺️', keywords: 'map ditu dungeon new', group: tx('物件') },
  { id: 'relation', action: 'relation', label: tx('屬性'), hint: tx('在頁面中顯示屬性'), icon: '⊟', keywords: 'relation property field 關聯 欄位 guanlian ziduan shuxing', group: tx('物件') },
  { id: 'mention', action: 'mention', label: tx('提及'), hint: '@', icon: '@', keywords: 'mention tiji', group: tx('物件') },
  { id: 'inlineSet', action: 'inlineSet', label: tx('內嵌集合'), hint: tx('顯示集合查詢'), icon: '▦', keywords: 'set inline database view collection neiqian', group: tx('物件') },
  { id: 'newCollection', action: 'newCollection', label: tx('新內嵌收藏集'), hint: tx('在頁面內建立'), icon: '▤', keywords: 'collection inline database new neiqian shoucang', group: tx('物件') },
  { id: 'newSet', action: 'newSet', label: tx('新內嵌集合查詢'), hint: tx('在頁面內建立'), icon: '🔎', keywords: 'set query inline database new neiqian jihe', group: tx('物件') },
];

export function filterSlash(q: string, nested = false): SlashItem[] {
  const s = q.trim().toLowerCase();
  const items = nested ? SLASH_ITEMS.filter((i) => !i.id.startsWith('columns')) : SLASH_ITEMS;
  if (!s) return items;
  return items.filter((i) => i.label.toLowerCase().includes(s) || i.keywords.includes(s) || i.id.includes(s));
}

export const LIST_TYPES: BlockType[] = ['bullet', 'numbered', 'todo', 'toggle'];
export const TEXTLIKE: BlockType[] = ['text', 'h1', 'h2', 'h3', 'quote', 'callout', 'code', 'bullet', 'numbered', 'todo', 'toggle'];

export const MARKDOWN_SHORTCUTS: [RegExp, BlockType][] = [
  [/^#\s$/, 'h1'],
  [/^##\s$/, 'h2'],
  [/^###\s$/, 'h3'],
  [/^[-*+]\s$/, 'bullet'],
  [/^1[.)]\s$/, 'numbered'],
  [/^\[\s?\]\s$/, 'todo'],
  // " then space: a quote (also the curly quotes phone keyboards type); > then space: a toggle.
  [/^["“”]\s$/, 'quote'],
  [/^>\s$/, 'toggle'],
  [/^```$/, 'code'],
  [/^---$/, 'divider'],
];

export const PLACEHOLDER: Partial<Record<BlockType, string>> = {
  h1: tx('標題 1'),
  h2: tx('標題 2'),
  h3: tx('標題 3'),
  quote: tx('引言'),
  callout: tx('提示內容'),
  code: tx('程式碼'),
  todo: tx('待辦事項'),
  bullet: tx('清單項目'),
  numbered: tx('清單項目'),
  toggle: tx('折疊標題'),
};

export const mkBlock = (type: BlockType = 'text', text = '', extra: Partial<Block> = {}): Block => ({
  id: newId('b'),
  type,
  text,
  ...extra,
});

/** Blocks hidden under collapsed toggles (nesting by indent). */
export function hiddenBlockIds(blocks: Block[]): Set<string> {
  const hidden = new Set<string>();
  let hideBelow: number | null = null;
  for (const b of blocks) {
    const indent = b.indent ?? 0;
    if (hideBelow !== null) {
      if (indent > hideBelow) {
        hidden.add(b.id);
        continue;
      }
      hideBelow = null;
    }
    if (b.type === 'toggle' && b.collapsed) hideBelow = indent;
  }
  return hidden;
}

/** What the closed toggle at `i` holds, not on the screen (nothing for an open one, or another block). */
export function closedToggleItems(blocks: Block[], i: number): Block[] {
  const b = blocks[i];
  if (b?.type !== 'toggle' || !b.collapsed) return [];
  let end = i + 1;
  while (end < blocks.length && (blocks[end].indent ?? 0) > (b.indent ?? 0)) end++;
  return blocks.slice(i + 1, end);
}

/** The blocks with these ids, and what the closed toggles among them hold. */
export function withToggleItems(blocks: Block[], ids: ReadonlySet<string>): Block[] {
  const all = new Set(ids);
  blocks.forEach((b, i) => ids.has(b.id) && closedToggleItems(blocks, i).forEach((x) => all.add(x.id)));
  return blocks.filter((b) => all.has(b.id));
}

/** Number shown for a numbered block: counts consecutive numbered siblings at the same indent. */
export function listNumber(blocks: Block[], index: number): number {
  const indent = blocks[index].indent ?? 0;
  let n = 1;
  for (let i = index - 1; i >= 0; i--) {
    const b = blocks[i];
    const bi = b.indent ?? 0;
    if (bi > indent) continue;
    if (bi < indent || b.type !== 'numbered') break;
    n++;
  }
  return n;
}
