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
  action?: 'link' | 'newPage' | 'inlineSet' | 'newCollection' | 'newSet' | 'mention';
  group: string;
}

export const SLASH_ITEMS: SlashItem[] = [
  { id: 'text', type: 'text', label: '文字', hint: '一般段落', icon: 'Aa', keywords: 'text paragraph wenzi', group: '文字' },
  { id: 'h1', type: 'h1', label: '標題 1', hint: '#', icon: 'H1', keywords: 'h1 heading title biaoti', group: '文字' },
  { id: 'h2', type: 'h2', label: '標題 2', hint: '##', icon: 'H2', keywords: 'h2 heading', group: '文字' },
  { id: 'h3', type: 'h3', label: '標題 3', hint: '###', icon: 'H3', keywords: 'h3 heading', group: '文字' },
  { id: 'quote', type: 'quote', label: '引言', hint: '>', icon: '❝', keywords: 'quote yinyan', group: '文字' },
  { id: 'callout', type: 'callout', label: '提示框', hint: '強調內容', icon: '💡', keywords: 'callout tishi', group: '文字' },
  { id: 'code', type: 'code', label: '程式碼', hint: '```', icon: '</>', keywords: 'code chengshi', group: '文字' },
  { id: 'todo', type: 'todo', label: '待辦', hint: '[]', icon: '☑', keywords: 'todo checkbox task daiban', group: '清單' },
  { id: 'bullet', type: 'bullet', label: '項目清單', hint: '-', icon: '•', keywords: 'bullet list', group: '清單' },
  { id: 'numbered', type: 'numbered', label: '編號清單', hint: '1.', icon: '1.', keywords: 'numbered list ordered', group: '清單' },
  { id: 'toggle', type: 'toggle', label: '折疊', hint: '可收合', icon: '▸', keywords: 'toggle fold zhedie', group: '清單' },
  { id: 'divider', type: 'divider', label: '分隔線', hint: '---', icon: '—', keywords: 'divider line hr', group: '其他' },
  { id: 'link', action: 'link', label: '連結到物件', hint: '物件卡片', icon: '↗', keywords: 'link object page lianjie', group: '物件' },
  { id: 'newPage', action: 'newPage', label: '新頁面', hint: '建立並連結', icon: '📄', keywords: 'page new ye', group: '物件' },
  { id: 'mention', action: 'mention', label: '提及', hint: '@', icon: '@', keywords: 'mention tiji', group: '物件' },
  { id: 'inlineSet', action: 'inlineSet', label: '內嵌集合', hint: '顯示集合查詢', icon: '▦', keywords: 'set inline database view collection neiqian', group: '物件' },
  { id: 'newCollection', action: 'newCollection', label: '新內嵌收藏集', hint: '在頁面內建立', icon: '▤', keywords: 'collection inline database new neiqian shoucang', group: '物件' },
  { id: 'newSet', action: 'newSet', label: '新內嵌集合查詢', hint: '在頁面內建立', icon: '🔎', keywords: 'set query inline database new neiqian jihe', group: '物件' },
];

export function filterSlash(q: string): SlashItem[] {
  const s = q.trim().toLowerCase();
  if (!s) return SLASH_ITEMS;
  return SLASH_ITEMS.filter((i) => i.label.toLowerCase().includes(s) || i.keywords.includes(s) || i.id.includes(s));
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
  [/^>\s$/, 'quote'],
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
