import { db } from './db';
import type { Block, EyesFile, EyesObject, ObjectType, Relation, Space, Widget } from './schema';
import { fromBase64, toBase64 } from '../lib/files';
import { htmlToText } from '../lib/sanitize';
import { mergeObject, sameObject } from '../lib/merge';
import { computeLinks } from '../lib/query';
import { saveVersion, versionSig } from './versions';
import { tx } from '../i18n';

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
  /** Files with their bytes as base64. Older backups have none. */
  files?: BackupFile[];
}

export type BackupFile = Omit<EyesFile, 'data'> & { data: string };

/**
 * `withFiles: false`: the pictures and attachments are left out (a small backup of
 * the text). Restoring it leaves the files already there as they are.
 */
export async function exportBackup(spaceId?: string, withFiles = true): Promise<Backup> {
  const bySpace = <T extends { spaceId: string }>(rows: T[]) => (spaceId ? rows.filter((r) => r.spaceId === spaceId) : rows);
  const [spaces, types, relations, objects, widgets, files, dev] = await Promise.all([
    db.spaces.toArray(),
    db.types.toArray(),
    db.relations.toArray(),
    db.objects.toArray(),
    db.widgets.toArray(),
    db.files.toArray(),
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
    files: withFiles ? bySpace(files).map((f) => ({ ...f, data: f.deletedAt ? '' : toBase64(f.data) })) : [],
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
export function mergeRecords<T extends Versioned>(local: T[], incoming: T[], preferIncoming = false): { put: T[]; stats: MergeStats } {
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
    } else if (rec.updatedAt > cur.updatedAt || (preferIncoming && rec.updatedAt === cur.updatedAt && JSON.stringify(rec) !== JSON.stringify(cur))) {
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
    throw new Error(tx('檔案不是有效的 JSON。'));
  }
  const b = data as Partial<Backup>;
  if (b?.format !== BACKUP_FORMAT) throw new Error(tx('這不是 EYES 備份檔。'));
  if (typeof b.version !== 'number' || b.version > BACKUP_VERSION) throw new Error(tx('備份檔版本較新，請先更新 App。'));
  for (const k of ['spaces', 'types', 'relations', 'objects', 'widgets'] as const) {
    if (!Array.isArray(b[k])) throw new Error(tx('備份檔缺少 {0}。', k));
  }
  return b as Backup;
}

/** Objects merge per field and per view, so edits from two devices both survive. */
async function importObjects(
  incoming: EyesObject[],
  onEach: (n?: number) => void = () => {},
  preferIncoming = false,
  /** Pages whose content the merge changes, as they were (for 版本記錄). */
  before: EyesObject[] = [],
): Promise<MergeStats> {
  const stats: MergeStats = { added: 0, updated: 0, skipped: 0 };
  const local = new Map((await db.objects.toArray()).map((o) => [o.id, o]));
  // Load relations up front: the loop below must not await anything, or a large
  // import outlives the IndexedDB transaction ("committed too early").
  const relsBySpace = new Map<string, Map<string, Relation>>();
  for (const r of await db.relations.toArray()) {
    if (r.deletedAt) continue;
    if (!relsBySpace.has(r.spaceId)) relsBySpace.set(r.spaceId, new Map());
    relsBySpace.get(r.spaceId)!.set(r.key, r);
  }
  const relsFor = (spaceId: string) => relsBySpace.get(spaceId) ?? new Map<string, Relation>();
  const put: EyesObject[] = [];
  for (const rec of incoming) {
    onEach();
    if (!rec || typeof rec.id !== 'string' || typeof rec.updatedAt !== 'number') {
      stats.skipped++;
      continue;
    }
    const cur = local.get(rec.id);
    const merged = cur ? mergeObject(cur, rec, preferIncoming) : rec;
    if (cur && sameObject(cur, merged)) {
      stats.skipped++;
      continue;
    }
    if (!merged.deletedAt) merged.links = computeLinks(merged, relsFor(merged.spaceId));
    if (cur && !cur.deletedAt && !cur.isHome && versionSig(cur) !== versionSig(merged)) before.push(cur);
    put.push(merged);
    if (cur) stats.updated++;
    else stats.added++;
  }
  // Saved in batches, so progress keeps moving on large imports.
  onEach(incoming.length - put.length);
  for (let i = 0; i < put.length; i += 200) {
    const batch = put.slice(i, i + 200);
    await db.objects.bulkPut(batch);
    onEach(batch.length);
  }
  return stats;
}

export async function importBackup(backup: Backup): Promise<MergeStats> {
  return importRecords(backup, (backup.files ?? []).filter((f) => f && typeof f.data === 'string'), (f) =>
    (f as BackupFile).data ? fromBase64((f as BackupFile).data) : new ArrayBuffer(0),
  );
}

export interface ImportRecords {
  spaces: Space[];
  types: ObjectType[];
  relations: Relation[];
  objects: EyesObject[];
  widgets: Widget[];
}

/**
 * Merge records into the database (see mergeRecords / mergeObject). Files are
 * compared without their bytes; `bytes` gives the bytes of the files that are put.
 */
export async function importRecords<F extends Omit<EyesFile, 'data'>>(
  data: ImportRecords,
  files: F[],
  bytes: (f: F) => ArrayBuffer,
  onProgress: (done: number, total: number) => void = () => {},
  /** Called once a file is stored, so its bytes can be let go. */
  onFileDone?: (f: F) => void,
  /** On equal dates the incoming records win (re-importing the same export; see mergeObject). */
  preferIncoming = false,
): Promise<MergeStats> {
  const total: MergeStats = { added: 0, updated: 0, skipped: 0 };
  const before: EyesObject[] = [];
  // Progress: one step per table, per object and per file.
  // Objects count twice: merged, then saved.
  const steps = 4 + data.objects.length * 2 + files.length;
  let step = 0;
  const tick = (n = 1) => onProgress((step += n), steps);
  const add = (s: MergeStats) => {
    total.added += s.added;
    total.updated += s.updated;
    total.skipped += s.skipped;
  };
  // 1. Records (small) in one transaction.
  await db.transaction('rw', [db.spaces, db.types, db.relations, db.objects, db.widgets], async () => {
    const pairs = [
      [db.spaces, data.spaces],
      [db.types, data.types],
      [db.relations, data.relations],
      [db.widgets, data.widgets],
    ] as const;
    for (const [table, rows] of pairs) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const t = table as any;
      const local = (await t.toArray()) as Versioned[];
      const { put, stats } = mergeRecords(local, rows as Versioned[], preferIncoming);
      if (put.length) await t.bulkPut(put);
      add(stats);
      tick();
    }
    add(await importObjects(data.objects, (n) => tick(n), preferIncoming, before));
  });
  // 版本記錄: what the merge changed, as it was here (a deletion on another
  // device can be undone on this one).
  for (const o of before) await saveVersion(o, 'sync').catch(() => false);
  // 2. Files, a few per transaction: only their bytes are large, and a phone
  // must not hold them all at once (nor everything already stored).
  for (let i = 0; i < files.length; i += FILE_BATCH) {
    const batch = files.slice(i, i + FILE_BATCH);
    await db.transaction('rw', db.files, async () => {
      const existing = await db.files.bulkGet(batch.map((f) => f.id));
      const local = existing.flatMap((f) => (f ? [{ id: f.id, updatedAt: f.updatedAt }] : []));
      const { put, stats } = mergeRecords<Versioned>(local, batch);
      if (put.length) await db.files.bulkPut((put as F[]).map((f) => ({ ...f, data: bytes(f) }) as EyesFile));
      add(stats);
    });
    batch.forEach((f) => onFileDone?.(f));
    tick(batch.length);
  }
  return total;
}

const FILE_BATCH = 4;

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

const fence = (lang: string, body: string) => '```' + lang + '\n' + body + '\n```';

export function blocksToMarkdown(blocks: Block[], nameOf: (id: string) => string, fileName: (id: string) => string | undefined = () => undefined): string {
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
        lines.push(fence(b.lang ?? '', htmlToText(b.text)));
        break;
      case 'divider':
        lines.push('---');
        break;
      case 'link':
      case 'set':
        lines.push(`→ ${b.targetId ? nameOf(b.targetId) : ''}`);
        break;
      case 'table': {
        const rows = b.rows ?? [];
        if (!rows.length) break;
        const width = Math.max(...rows.map((r) => r.length));
        const cell = (v: string | undefined) => inlineToMarkdown(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
        const row = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => cell(r[i])).join(' | ')} |`;
        const sep = `| ${Array(width).fill('---').join(' | ')} |`;
        const [head, ...rest] = b.headerRow ? rows : [Array<string>(width).fill(''), ...rows];
        lines.push([row(head), sep, ...rest.map(row)].join('\n'));
        break;
      }
      case 'columns':
        for (const col of b.columns ?? []) {
          const md = blocksToMarkdown(col, nameOf, fileName);
          if (md.trim()) lines.push(md);
        }
        break;
      case 'latex':
        lines.push(`$$\n${htmlToText(b.text)}\n$$`);
        break;
      case 'file': {
        const name = (b.fileId && fileName(b.fileId)) || b.url || tx('附件');
        const caption = t || name;
        if (b.url && b.processor === 'image') lines.push(`![${caption}](${b.url})`);
        else if (b.url) lines.push(`[${caption}](${b.url})`);
        else lines.push(`📎 ${name}${t ? ` — ${t}` : ''}`);
        break;
      }
      case 'embed':
        if (b.processor && !b.url) lines.push(fence(b.processor, htmlToText(b.text)));
        else if (b.url) lines.push(`<${b.url}>`);
        break;
      case 'bookmark':
        if (b.url) lines.push(`[${t || b.url}](${b.url})${b.desc ? ` — ${inlineToMarkdown(b.desc)}` : ''}`);
        break;
      case 'toc':
      case 'recent':
      case 'favorites':
      case 'activity':
      case 'editTodos':
      case 'shared':
      case 'tasks':
        break;
      case 'progress':
        lines.push(`${t ? tx('{0}：', t) : ''}${b.value ?? b.min ?? 0} / ${b.max ?? 100}`);
        break;
      default:
        lines.push(t);
    }
  }
  return lines.join('\n\n').replace(/\n\n(?=\s*(- |\d+\. ))/g, '\n');
}
