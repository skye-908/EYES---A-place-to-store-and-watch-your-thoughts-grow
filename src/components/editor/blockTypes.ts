import type { Block, BlockType } from '../../db/schema';
import { newId } from '../../lib/id';

export interface SlashItem {
  id: string;
  label: string;
  hint: string;
  icon: string;
  keywords: string;
  /** Block type to turn into; or an action. */
  type?: BlockType;
  action?: 'link' | 'newPage' | 'inlineSet' | 'newCollection' | 'newSet' | 'mention' | 'relation' | 'progressRelation';
  /** Builds the block to insert, for blocks that start with content. */
  make?: () => Block;
  group: string;
}

const emptyRows = (r: number, c: number) => Array.from({ length: r }, () => Array<string>(c).fill(''));
const columns = (n: number) => () => mkBlock('columns', '', { columns: Array.from({ length: n }, () => [mkBlock()]) });

export const SLASH_ITEMS: SlashItem[] = [
  { id: 'text', type: 'text', label: '文字', hint: '一般段落', icon: 'Aa', keywords: 'text paragraph wenzi', group: '文字' },
  { id: 'h1', type: 'h1', label: '標題 1', hint: '#', icon: 'H1', keywords: 'h1 heading title biaoti', group: '文字' },
  { id: 'h2', type: 'h2', label: '標題 2', hint: '##', icon: 'H2', keywords: 'h2 heading', group: '文字' },
  { id: 'h3', type: 'h3', label: '標題 3', hint: '###', icon: 'H3', keywords: 'h3 heading', group: '文字' },
  { id: 'quote', type: 'quote', label: '引言', hint: '"', icon: '❝', keywords: 'quote yinyan', group: '文字' },
  { id: 'callout', type: 'callout', label: '提示框', hint: '強調內容', icon: '💡', keywords: 'callout tishi', group: '文字' },
  { id: 'code', type: 'code', label: '程式碼', hint: '```', icon: '</>', keywords: 'code chengshi', group: '文字' },
  { id: 'todo', type: 'todo', label: '待辦', hint: '[]', icon: '☑', keywords: 'todo checkbox task daiban', group: '清單' },
  { id: 'bullet', type: 'bullet', label: '項目清單', hint: '-', icon: '•', keywords: 'bullet list', group: '清單' },
  { id: 'numbered', type: 'numbered', label: '編號清單', hint: '1.', icon: '1.', keywords: 'numbered list ordered', group: '清單' },
  { id: 'toggle', type: 'toggle', label: '折疊', hint: '>', icon: '▸', keywords: 'toggle fold zhedie', group: '清單' },
  { id: 'divider', type: 'divider', label: '分隔線', hint: '---', icon: '—', keywords: 'divider line hr', group: '其他' },
  { id: 'table', label: '表格', hint: '列與欄', icon: '⊞', keywords: 'table biaoge grid', group: '版面', make: () => mkBlock('table', '', { rows: emptyRows(3, 3), headerRow: true }) },
  { id: 'columns2', label: '兩欄', hint: '並排內容', icon: '◫', keywords: 'columns layout two liang lan', group: '版面', make: columns(2) },
  { id: 'columns3', label: '三欄', hint: '並排內容', icon: '▥', keywords: 'columns layout three san lan', group: '版面', make: columns(3) },
  { id: 'toc', label: '目錄', hint: '列出標題', icon: '☰', keywords: 'toc table of contents mulu', group: '版面', make: () => mkBlock('toc') },
  { id: 'progress', action: 'progressRelation', label: '數字條', hint: '數字條屬性（上下限在屬性設定）', icon: '▰', keywords: 'progress number bar meter shuzi bili', group: '物件' },
  { id: 'recent', label: '最近編輯', hint: '最近修改的物件', icon: '🕘', keywords: 'recent edited zuijin bianji', group: '物件', make: () => mkBlock('recent', '', { limit: 8 }) },
  { id: 'editTodos', label: '繼續編輯...', hint: '稍後回來的條目', icon: '📝', keywords: 'continue later todo jixu bianji shaohou', group: '物件', make: () => mkBlock('editTodos') },
  { id: 'activity', label: '編輯紀錄', hint: '每日編輯條目與字數', icon: '🗓️', keywords: 'activity heatmap calendar bianji jilu tongji', group: '物件', make: () => mkBlock('activity') },
  { id: 'favorites', label: '我的最愛', hint: '加入最愛的物件', icon: '⭐', keywords: 'favorites star zuiai', group: '物件', make: () => mkBlock('favorites', '', { limit: 8 }) },
  { id: 'image', label: '圖片', hint: '上傳或網址', icon: '🖼', keywords: 'image picture photo tupian', group: '媒體', make: () => mkBlock('file', '', { processor: 'image' }) },
  { id: 'video', label: '影片', hint: '上傳或網址', icon: '🎬', keywords: 'video movie yingpian', group: '媒體', make: () => mkBlock('file', '', { processor: 'video' }) },
  { id: 'audio', label: '音訊', hint: '上傳或網址', icon: '🎵', keywords: 'audio sound music yinxun', group: '媒體', make: () => mkBlock('file', '', { processor: 'audio' }) },
  { id: 'file', label: '檔案', hint: '附件', icon: '📎', keywords: 'file attachment pdf dangan fujian', group: '媒體', make: () => mkBlock('file', '', { processor: 'any' }) },
  { id: 'bookmark', label: '書籤', hint: '網址卡片', icon: '🔖', keywords: 'bookmark url web shuqian', group: '媒體', make: () => mkBlock('bookmark') },
  { id: 'embed', label: '嵌入網址', hint: 'YouTube、地圖…', icon: '▶', keywords: 'embed iframe youtube video map qianru', group: '媒體', make: () => mkBlock('embed') },
  { id: 'latex', label: 'LaTeX 公式', hint: 'KaTeX', icon: '∑', keywords: 'latex math formula equation katex gongshi', group: '進階', make: () => mkBlock('latex') },
  { id: 'mermaid', label: 'Mermaid 圖表', hint: '流程圖', icon: '⧉', keywords: 'mermaid diagram chart flowchart tubiao', group: '進階', make: () => mkBlock('embed', '', { processor: 'mermaid' }) },
  { id: 'link', action: 'link', label: '連結到物件', hint: '物件卡片', icon: '↗', keywords: 'link object page lianjie', group: '物件' },
  { id: 'newPage', action: 'newPage', label: '新頁面', hint: '建立並連結', icon: '📄', keywords: 'page new ye', group: '物件' },
  { id: 'relation', action: 'relation', label: '關聯', hint: '在頁面中顯示欄位', icon: '⊟', keywords: 'relation property field guanlian ziduan', group: '物件' },
  { id: 'mention', action: 'mention', label: '提及', hint: '@', icon: '@', keywords: 'mention tiji', group: '物件' },
  { id: 'inlineSet', action: 'inlineSet', label: '內嵌集合', hint: '顯示集合查詢', icon: '▦', keywords: 'set inline database view collection neiqian', group: '物件' },
  { id: 'newCollection', action: 'newCollection', label: '新內嵌收藏集', hint: '在頁面內建立', icon: '▤', keywords: 'collection inline database new neiqian shoucang', group: '物件' },
  { id: 'newSet', action: 'newSet', label: '新內嵌集合查詢', hint: '在頁面內建立', icon: '🔎', keywords: 'set query inline database new neiqian jihe', group: '物件' },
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
  h1: '標題 1',
  h2: '標題 2',
  h3: '標題 3',
  quote: '引言',
  callout: '提示內容',
  code: '程式碼',
  todo: '待辦事項',
  bullet: '清單項目',
  numbered: '清單項目',
  toggle: '折疊標題',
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
