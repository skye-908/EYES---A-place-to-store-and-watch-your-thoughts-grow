// 從 PDF 匯入條目: each entry a new object from the template, its values filled in,
// in the collection it was asked for.
import type { Id, RelationValue } from './schema';
import { db } from './db';
import { addOption, addToCollection, createObject } from './repo';
import { fillBlocks, fillsOf, propValue, valueOf } from '../lib/fillTemplate';
import type { Entry } from '../lib/pdfEntries';
import { norm } from '../lib/pdfEntries';

export interface PdfImport {
  spaceId: Id;
  typeId: Id;
  /** null: a blank page. */
  templateId: Id | null;
  /** The collection they go in (a set finds them by itself). */
  collectionId?: Id;
  /** Values the view asks for, so they show in it. */
  relations: Record<string, RelationValue>;
  entries: Entry[];
  /** What the page is called: a source's id. */
  title: string;
  /** Where each source goes. */
  map: Record<string, string>;
  /** What the names alone say (the place is that source's own). */
  matched: Record<string, string>;
  /** The sources, in order. */
  ids: string[];
}

export function titleOf(e: Entry, from: string): string {
  const v = valueOf(e, from);
  return (v.inline || v.body[0] || e.title).trim();
}

export async function importEntries(p: PdfImport, onDone?: (done: number) => void): Promise<Id[]> {
  const rels = new Map((await db.relations.where('spaceId').equals(p.spaceId).toArray()).filter((r) => !r.deletedAt).map((r) => [r.key, r]));
  const type = await db.types.get(p.typeId);
  const made: Id[] = [];

  // Options that are not there yet, once each, before the pages that use them.
  const options = new Map<string, Id>();
  const optionId = (key: string, label: string) => `${key}\n${norm(label) || label}`;
  for (const [source, to] of Object.entries(p.map)) {
    const rel = to.startsWith('prop:') ? rels.get(to.slice(5)) : undefined;
    if (!rel || (rel.format !== 'select' && rel.format !== 'tag')) continue;
    for (const o of rel.options) if (!options.has(optionId(rel.key, o.label))) options.set(optionId(rel.key, o.label), o.id);
    const wanted = new Set<string>();
    for (const e of p.entries) propValue(plain(e, source), rel, (l) => (wanted.add(l), l));
    for (const l of wanted) if (!options.has(optionId(rel.key, l))) options.set(optionId(rel.key, l), (await addOption(rel.id, l)).id);
  }

  for (const e of p.entries) {
    const relations: Record<string, RelationValue> = { ...(type?.layout === 'todo' ? { done: false } : {}), ...p.relations };
    const extra: string[] = [];
    for (const [source, to] of Object.entries(p.map)) {
      const rel = to.startsWith('prop:') ? rels.get(to.slice(5)) : undefined;
      if (!rel) continue;
      const v = propValue(plain(e, source), rel, (l) => options.get(optionId(rel.key, l))!);
      if (v === null) continue;
      relations[rel.key] = v;
      if (!type?.relationKeys.includes(rel.key)) extra.push(rel.key);
    }
    const fills = fillsOf(e, p.map, p.ids, p.matched);
    const o = await createObject(p.spaceId, p.typeId, { name: titleOf(e, p.title), relations, extraRelationKeys: extra }, p.templateId, (x) => {
      x.blocks = fillBlocks(x.blocks, fills);
    });
    made.push(o.id);
    onDone?.(made.length);
  }
  if (p.collectionId) await addToCollection(p.collectionId, made);
  return made;
}

const plain = (e: Entry, source: string) => {
  const v = valueOf(e, source);
  return [v.inline, ...v.body].filter(Boolean).join('\n');
};
