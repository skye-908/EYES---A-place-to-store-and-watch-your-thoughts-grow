// 已分享項目: each thing shared to EYES becomes a page of its own, marked so that the
// home page's tool lists it until it is taken off (the page stays). The same for 快速記錄.
import { mimeFromName } from '../lib/files';
import { newId } from '../lib/id';
import { escapeHtml } from '../lib/sanitize';
import { readShared, type Share } from '../lib/share';
import { db } from './db';
import { addFile, createObject, updateObject } from './repo';
import type { Block, EyesObject, Id } from './schema';
import { typeId } from './seed';
import { tx } from '../i18n';

const KEY = '__shared';
/** When it was shared to EYES (0: it was not, or was taken off the list). */
export const sharedAt = (o: EyesObject): number => Number(o.relations[KEY]) || 0;

/** Off the list; the page itself stays. */
export async function takeOffShared(id: Id): Promise<void> {
  const o = await db.objects.get(id);
  if (o) await updateObject(id, { relations: { ...o.relations, [KEY]: null } });
}

const URLS = /https?:\/\/[^\s<>"'，。、；！？）】」』]+/g;
const block = (type: Block['type'], text = '', extra: Partial<Block> = {}): Block => ({ id: newId('b'), type, text, ...extra });
const short = (s: string) => (s.length > 80 ? `${s.slice(0, 79)}…` : s);

function linked(line: string): string {
  let out = '';
  let at = 0;
  for (const m of line.matchAll(URLS)) {
    out += `${escapeHtml(line.slice(at, m.index))}<a href="${escapeHtml(m[0])}">${escapeHtml(m[0])}</a>`;
    at = m.index + m[0].length;
  }
  return out + escapeHtml(line.slice(at));
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** What a share's page is made of (its files' blocks aside). */
export function sharedContent(s: Pick<Share, 'subject' | 'text' | 'files'>): { name: string; url?: string; blocks: Block[] } {
  const text = s.text.replace(/\r\n?/g, '\n').trim();
  const subject = s.subject.replace(/\s+/g, ' ').trim();
  const urls = [...new Set(text.match(URLS) ?? [])];
  const rest = text.replace(URLS, ' ').replace(/\s+/g, ' ').trim();
  // A link, maybe with its title: a bookmark.
  if (urls.length === 1 && rest.length <= 200 && !s.files.length) {
    const title = subject || rest || hostOf(urls[0]);
    const desc = rest && rest !== title ? rest : '';
    return { name: short(title), url: urls[0], blocks: [block('bookmark', escapeHtml(title), { url: urls[0], ...(desc ? { desc: escapeHtml(desc) } : {}) })] };
  }
  const lines = text ? text.split('\n') : [];
  const first = lines.find((l) => l.trim())?.trim() ?? '';
  const file = s.files[0]?.name.replace(/\.[^.]+$/, '') ?? '';
  // Blank lines between paragraphs are not kept as empty blocks.
  return { name: short(subject || first || file || tx('已分享項目')), blocks: lines.filter((l) => l.trim()).map((l) => block('text', linked(l))) };
}

/** Make the page of a share, in this space; its name. Made once, even when the same share comes again (''). */
export async function createShared(spaceId: Id, s: Share): Promise<string> {
  const id = `obj_share_${s.id}`;
  if (await db.objects.get(id)) return '';
  const { name, url, blocks } = sharedContent(s);
  const files: Block[] = [];
  for (const [i, f] of s.files.entries()) {
    const mime = f.mime && !f.mime.includes('*') ? f.mime : mimeFromName(f.name);
    const ext = mime.split('/')[1]?.replace('jpeg', 'jpg') ?? '';
    const fileId = await addFile(spaceId, f.name || `${tx('分享')} ${i + 1}${/^[a-z0-9]{2,4}$/.test(ext) ? `.${ext}` : ''}`, mime, await readShared(s, i));
    files.push(block('file', '', { fileId }));
  }
  const body = [...files, ...blocks];
  await createObject(
    spaceId,
    typeId(spaceId, url ? 'bookmark' : 'page'),
    { id, name, blocks: body.length ? body : [block('text')], relations: { [KEY]: s.at, ...(url ? { url } : {}) } },
    null,
  );
  return name;
}

/** 快速記錄: a page of what was jotted down, listed with the shared ones until it is sorted.
 *  The first line is its title. */
export async function createQuick(spaceId: Id, text: string, pictures: File[] = []): Promise<EyesObject> {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  const first = lines[0]?.trim() ?? '';
  const urls = text.match(URLS) ?? [];
  const link = urls.length === 1 && lines.length === 1 && !pictures.length ? sharedContent({ subject: '', text, files: [] }) : null;
  // A title that is cut or holds a link is written out below as well.
  const body = first !== short(first) || first.match(URLS) ? lines : lines.slice(1);
  const files: Block[] = [];
  for (const f of pictures) files.push(block('file', '', { fileId: await addFile(spaceId, f.name || tx('圖片'), f.type || mimeFromName(f.name), await f.arrayBuffer()) }));
  const blocks = link?.blocks ?? [...body.map((l) => block('text', linked(l))), ...files];
  return createObject(
    spaceId,
    typeId(spaceId, link?.url ? 'bookmark' : 'page'),
    { name: link?.name ?? (short(first) || tx('快速記錄')), blocks: blocks.length ? blocks : [block('text')], relations: { [KEY]: Date.now(), ...(link?.url ? { url: link.url } : {}) } },
    null,
  );
}
