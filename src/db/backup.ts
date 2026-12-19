import { db } from './db';
import type { Block, EyesObject, ObjectType, Relation, Space, Widget } from './schema';
import { htmlToText } from '../lib/sanitize';
import { mergeObject, sameObject } from '../lib/merge';
import { computeLinks } from '../lib/query';

export const BACKUP_FORMAT = 'eyes-backup';
export const BACKUP_VERSION = 1;

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: number;
  device?: string;
  spaces: Space[];
  types: ObjectType[];
  relations: Relation[];
  objects: EyesObject[];
  widgets: Widget[];
}

export async function exportBackup(spaceId?: string): Promise<Backup> {
  const bySpace = <T extends { spaceId: string }>(rows: T[]) => (spaceId ? rows.filter((r) => r.spaceId === spaceId) : rows);
  const [spaces, types, relations, objects, widgets, dev] = await Promise.all([
    db.spaces.toArray(),
    db.types.toArray(),
    db.relations.toArray(),
    db.objects.toArray(),
    db.widgets.toArray(),
    db.meta.get('deviceId'),
  ]);
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: Date.now(),
    device: dev?.value as string | undefined,
    spaces: spaceId ? spaces.filter((s) => s.id === spaceId) : spaces,
    types: bySpace(types),
    relations: bySpace(relations),
    objects: bySpace(objects),
    widgets: bySpace(widgets),
  };
}

export interface MergeStats {
  added: number;
  updated: number;
  skipped: number;
}

type Versioned = { id: string; updatedAt: number };

/**
 * Last-writer-wins merge per record. An incoming record replaces the local one
 * only when it is strictly newer, so importing the same backup twice is a no-op
 * and importing an old backup never overwrites newer local edits.
 */
export function mergeRecords<T extends Versioned>(local: T[], incoming: T[]): { put: T[]; stats: MergeStats } {
  const byId = new Map(local.map((r) => [r.id, r]));
  const put: T[] = [];
  const stats: MergeStats = { added: 0, updated: 0, skipped: 0 };
  for (const rec of incoming) {
    if (!rec || typeof rec.id !== 'string' || typeof rec.updatedAt !== 'number') {
      stats.skipped++;
      continue;
    }
    const cur = byId.get(rec.id);
    if (!cur) {
      put.push(rec);
      stats.added++;
    } else if (rec.updatedAt > cur.updatedAt) {
      put.push(rec);
      stats.updated++;
    } else {
      stats.skipped++;
    }
  }
  return { put, stats };
}

export function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('檔案不是有效的 JSON。');
  }
  const b = data as Partial<Backup>;
  if (b?.format !== BACKUP_FORMAT) throw new Error('這不是 EYES 備份檔。');
  if (typeof b.version !== 'number' || b.version > BACKUP_VERSION) throw new Error('備份檔版本較新，請先更新 App。');
  for (const k of ['spaces', 'types', 'relations', 'objects', 'widgets'] as const) {
    if (!Array.isArray(b[k])) throw new Error(`備份檔缺少 ${k}。`);
  }
  return b as Backup;
}

/** Objects merge per field and per view, so edits from two devices both survive. */
async function importObjects(incoming: EyesObject[]): Promise<MergeStats> {
  const stats: MergeStats = { added: 0, updated: 0, skipped: 0 };
  const local = new Map((await db.objects.toArray()).map((o) => [o.id, o]));
  const relsBySpace = new Map<string, Map<string, Relation>>();
  const relsFor = async (spaceId: string) => {
    if (!relsBySpace.has(spaceId)) {
      const rels = await db.relations.where('spaceId').equals(spaceId).toArray();
      relsBySpace.set(spaceId, new Map(rels.filter((r) => !r.deletedAt).map((r) => [r.key, r])));
    }
    return relsBySpace.get(spaceId)!;
  };
  const put: EyesObject[] = [];
  for (const rec of incoming) {
    if (!rec || typeof rec.id !== 'string' || typeof rec.updatedAt !== 'number') {
      stats.skipped++;
      continue;
    }
    const cur = local.get(rec.id);
    const merged = cur ? mergeObject(cur, rec) : rec;
    if (cur && sameObject(cur, merged)) {
      stats.skipped++;
      continue;
    }
    if (!merged.deletedAt) merged.links = computeLinks(merged, await relsFor(merged.spaceId));
    put.push(merged);
    if (cur) stats.updated++;
    else stats.added++;
  }
  if (put.length) await db.objects.bulkPut(put);
  return stats;
}

export async function importBackup(backup: Backup): Promise<MergeStats> {
  const total: MergeStats = { added: 0, updated: 0, skipped: 0 };
  const add = (s: MergeStats) => {
    total.added += s.added;
    total.updated += s.updated;
    total.skipped += s.skipped;
  };
  await db.transaction('rw', [db.spaces, db.types, db.relations, db.objects, db.widgets], async () => {
    const pairs = [
      [db.spaces, backup.spaces],
      [db.types, backup.types],
      [db.relations, backup.relations],
      [db.objects, backup.objects],
      [db.widgets, backup.widgets],
    ] as const;
    for (const [table, rows] of pairs) {
      if (table === db.objects) continue; // merged field by field below
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const t = table as any;
      const local = (await t.toArray()) as Versioned[];
      const { put, stats } = mergeRecords(local, rows as Versioned[]);
      if (put.length) await t.bulkPut(put);
      add(stats);
    }
    add(await importObjects(backup.objects));
  });
  return total;
}

// ---------------------------------------------------------------- markdown

function inlineToMarkdown(html: string): string {
  return htmlToText(
    html
      .replace(/<b>(.*?)<\/b>/g, '**$1**')
      .replace(/<i>(.*?)<\/i>/g, '_$1_')
      .replace(/<s>(.*?)<\/s>/g, '~~$1~~')
      .replace(/<code>(.*?)<\/code>/g, '`$1`')
      .replace(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g, '[$2]($1)'),
  );
}

export function blocksToMarkdown(blocks: Block[], nameOf: (id: string) => string): string {
  const lines: string[] = [];
  let n = 0;
  for (const b of blocks) {
    const pad = '  '.repeat(b.indent ?? 0);
    const t = inlineToMarkdown(b.text);
    if (b.type !== 'numbered') n = 0;
    switch (b.type) {
      case 'h1':
        lines.push(`# ${t}`);
        break;
      case 'h2':
        lines.push(`## ${t}`);
        break;
      case 'h3':
        lines.push(`### ${t}`);
        break;
      case 'bullet':
        lines.push(`${pad}- ${t}`);
        break;
      case 'numbered':
        lines.push(`${pad}${++n}. ${t}`);
        break;
      case 'todo':
        lines.push(`${pad}- [${b.checked ? 'x' : ' '}] ${t}`);
        break;
      case 'toggle':
        lines.push(`${pad}- ▸ ${t}`);
        break;
      case 'quote':
        lines.push(`> ${t}`);
        break;
      case 'callout':
        lines.push(`> ${b.icon ?? '💡'} ${t}`);
        break;
      case 'code':
        lines.push('```' + (b.lang ?? ''), htmlToText(b.text), '```');
        break;
      case 'divider':
        lines.push('---');
        break;
      case 'link':
      case 'set':
        lines.push(`→ ${b.targetId ? nameOf(b.targetId) : ''}`);
        break;
      default:
        lines.push(t);
    }
  }
  return lines.join('\n\n').replace(/\n\n(?=\s*(- |\d+\. ))/g, '\n');
}
