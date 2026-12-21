// Blocks copied or cut in selection mode (long-press a block for two seconds,
// or 選取 in the block menu). Kept in the app, so they paste as blocks (types,
// colours, columns…) into any page; their text also goes to the system
// clipboard for other apps.
import type { Block } from '../../db/schema';
import { allBlocks, blockPlain } from '../../lib/blocks';
import { newId } from '../../lib/id';

const KEY = 'eyes.blockClipboard';

export interface BlockClip {
  blocks: Block[];
  text: string;
}

/** A copy with new ids all the way down, without what belongs to the original (稍後回來, template link). */
export function cloneBlock(b: Block): Block {
  const { editTodo: _t, tpl: _p, ...rest } = b;
  return { ...rest, id: newId(), ...(b.columns ? { columns: b.columns.map((c) => c.map(cloneBlock)) } : {}) };
}

/** The blocks' text, one line each (columns too), indented as they are. */
export function blocksText(blocks: Block[]): string {
  return blocks
    .flatMap((b) => (b.columns ? allBlocks(b.columns.flat()) : [b]))
    .map((b) => '  '.repeat(b.indent ?? 0) + blockPlain(b))
    .join('\n');
}

export async function copyBlocks(blocks: Block[]): Promise<void> {
  const clip: BlockClip = { blocks: blocks.map((b) => structuredClone(b)), text: blocksText(blocks) };
  memory = clip;
  try {
    localStorage.setItem(KEY, JSON.stringify(clip));
  } catch {
    // Too big for storage: kept for this session only.
    localStorage.removeItem(KEY);
  }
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
