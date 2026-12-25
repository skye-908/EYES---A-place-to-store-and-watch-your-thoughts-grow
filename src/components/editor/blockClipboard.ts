// Blocks copied or cut in selection mode (long-press a block for two seconds,
// or 選取 in the block menu). Kept in the app, so they paste as blocks (types,
// colours, columns…) into any page; their text also goes to the system
// clipboard for other apps.
import type { Block } from '../../db/schema';
import { allBlocks, blockPlain, withoutMarks } from '../../lib/blocks';
import { newId } from '../../lib/id';

const KEY = 'eyes.blockClipboard';

export interface BlockClip {
  blocks: Block[];
  text: string;
  /** Text selected in the page (not whole blocks): it goes on in the line it is pasted into. */
  inline?: { firstWhole: boolean };
}

/** A copy with new ids all the way down, without what belongs to the original (稍後回來, template link). */
export function cloneBlock(b: Block): Block {
  const { editTodo: _t, tpl: _p, ...rest } = withoutMarks([b])[0];
  return { ...rest, id: newId(), ...(b.columns ? { columns: b.columns.map((c) => c.map(cloneBlock)) } : {}) };
}

/** The blocks' text, one line each (columns too), indented as they are; a page's card is its name. */
export function blocksText(blocks: Block[], nameOf: (id: string) => string = () => ''): string {
  return blocks
    .flatMap((b) => (b.columns ? allBlocks(b.columns.flat()) : [b]))
    .map((b) => '  '.repeat(b.indent ?? 0) + (blockPlain(b) || (b.targetId ? nameOf(b.targetId) : '')))
    .join('\n');
}

/** Keep it for pasting in the app. */
export function saveClip(clip: BlockClip): void {
  memory = clip;
  try {
    localStorage.setItem(KEY, JSON.stringify(clip));
  } catch {
    // Too big for storage: kept for this session only.
    localStorage.removeItem(KEY);
  }
}

/** The copied blocks, if `text` (what is being pasted) is still theirs. */
export function clipFor(text: string): BlockClip | null {
  const clip = readBlockClip();
  const plain = (t: string) => t.replace(/\r/g, '').replace(/\u00a0/g, ' ').trim();
  return clip?.blocks.length && plain(clip.text) === plain(text) ? clip : null;
}

/**
 * The same for text a phone keyboard typed in from its clipboard strip: only when it holds
 * links, as the same words could also just have been written.
 */
export function linkClipFor(typed: string | null | undefined): BlockClip | null {
  if (!typed || typed.trim().length < 2) return null;
  const clip = clipFor(typed);
  return clip && allBlocks(clip.blocks).some((b) => b.targetId || /data-mention=|data-smart=|<a /.test(b.text)) ? clip : null;
}

export async function copyBlocks(blocks: Block[], nameOf: (id: string) => string): Promise<void> {
  const clip: BlockClip = { blocks: blocks.map((b) => structuredClone(b)), text: blocksText(blocks, nameOf) };
  saveClip(clip);
  await navigator.clipboard?.writeText(clip.text).catch(() => undefined);
}

let memory: BlockClip | null = null;

export function readBlockClip(): BlockClip | null {
  if (memory) return memory;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as BlockClip;
  } catch {
    /* fall through */
  }
  return memory;
}
