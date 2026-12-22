// Reading a 純純寫作 (Pure Writer) backup (.pwb).
//
// A .pwb is a 7-Zip archive (LZMA2) holding the app's SQLite database. In it:
//  - Folder: the books (the folder PW_Trash is the app's trash);
//  - Category: the volumes / sections of a book;
//  - Article: the documents, in a book and possibly in a volume, as plain text.
// Each book's documents and volumes are one ordered list (`rank`): the documents
// outside any volume first, then each volume followed by its documents; inside a
// volume the documents follow `orderKey`. Deleted rows are left out.
//
// Both decoders (7-Zip and SQLite, as WebAssembly) are loaded only when importing.

export interface PwDoc {
  id: string;
  title: string;
  /** The paragraphs, blank lines left out. */
  paragraphs: string[];
  created: number;
  updated: number;
}

export interface PwVolume {
  id: string;
  name: string;
  description: string;
  docs: PwDoc[];
}

export type PwItem = { kind: 'doc'; doc: PwDoc } | { kind: 'volume'; volume: PwVolume };

export interface PwBook {
  id: string;
  name: string;
  description: string;
  created: number;
  items: PwItem[];
}

export interface FolderRow {
  id: string;
  name: string;
  description: string | null;
  rank: number;
  createdTime: number;
  deleted: number;
}
export interface CategoryRow {
  id: string;
  folderId: string;
  name: string;
  description: string | null;
  rank: number;
  orderKey: string | null;
  deleted: number;
}
export interface ArticleRow {
  id: string;
  folderId: string;
  categoryId: string | null;
  title: string;
  content: string;
  rank: number;
  orderKey: string | null;
  createTime: number;
  updateTime: number;
  deleted: number;
}

const TRASH = 'PW_Trash';

/** A document's paragraphs: one per line, blank lines left out. */
export function paragraphsOf(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .filter((l) => l.trim() !== '');
}

function docOf(a: ArticleRow): PwDoc {
  const paragraphs = paragraphsOf(a.content);
  const first = (paragraphs[0] ?? '').trim();
  return {
    id: a.id,
    // Untitled documents are named by their first line, as 純純寫作 shows them.
    title: a.title.trim() || (first.length > 30 ? `${first.slice(0, 30)}…` : first) || '未命名',
    paragraphs,
    created: a.createTime,
    updated: a.updateTime,
  };
}

const byOrder = <T extends { rank: number; orderKey: string | null }>(a: T, b: T) =>
  a.orderKey && b.orderKey && a.orderKey !== b.orderKey ? (a.orderKey < b.orderKey ? -1 : 1) : a.rank - b.rank;

/** The books, in 純純寫作's order, from the database's rows. */
export function booksFromRows(folders: FolderRow[], categories: CategoryRow[], articles: ArticleRow[]): PwBook[] {
  const live = articles.filter((a) => !a.deleted);
  const cats = categories.filter((c) => !c.deleted);
  return folders
    .filter((f) => !f.deleted && f.id !== TRASH)
    .sort((a, b) => a.rank - b.rank)
    .map((f) => {
      const mine = live.filter((a) => a.folderId === f.id);
      const vols = cats.filter((c) => c.folderId === f.id);
      const volIds = new Set(vols.map((v) => v.id));
      // Documents of a volume that is gone count as outside any volume.
      const loose = mine.filter((a) => !a.categoryId || !volIds.has(a.categoryId));
      const list: { rank: number; item: PwItem }[] = [
        ...loose.map((a) => ({ rank: a.rank, item: { kind: 'doc' as const, doc: docOf(a) } })),
        ...vols.map((v) => ({
          rank: v.rank,
          item: {
            kind: 'volume' as const,
            volume: {
              id: v.id,
              name: v.name.trim() || '未命名',
              description: (v.description ?? '').trim(),
              docs: mine
                .filter((a) => a.categoryId === v.id)
                .sort(byOrder)
                .map(docOf),
            },
          },
        })),
      ];
      // Loose documents first (in their order), then the volumes in theirs.
      const docs = list.filter((x) => x.item.kind === 'doc');
      const volumes = list.filter((x) => x.item.kind === 'volume');
      docs.sort((a, b) => a.rank - b.rank);
      volumes.sort((a, b) => {
        const va = vols.find((v) => v.id === (a.item as { volume: PwVolume }).volume.id)!;
        const vb = vols.find((v) => v.id === (b.item as { volume: PwVolume }).volume.id)!;
        return byOrder(va, vb);
      });
      return {
        id: f.id,
        name: f.name.trim() || '未命名',
        description: (f.description ?? '').trim(),
        created: f.createdTime,
        items: [...docs, ...volumes].map((x) => x.item),
      };
    });
}

/** The files in a 7-Zip archive (name → bytes). */
async function unpack7z(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const [{ default: SevenZip }, { default: wasmUrl }] = await Promise.all([import('7z-wasm'), import('7z-wasm/7zz.wasm?url')]);
  const errors: string[] = [];
  const sz = await SevenZip({ locateFile: () => wasmUrl, print: () => {}, printErr: (s: string) => errors.push(s) });
  sz.FS.writeFile('/in.7z', bytes);
  sz.FS.mkdir('/out');
  sz.FS.chdir('/out');
  try {
    sz.callMain(['x', '-y', '/in.7z']);
  } catch (e) {
    throw new Error(`無法解開備份檔：${errors.join(' ') || (e instanceof Error ? e.message : String(e))}`);
  }
  const out = new Map<string, Uint8Array>();
  for (const name of sz.FS.readdir('/out') as string[]) {
    if (name === '.' || name === '..') continue;
    out.set(name, sz.FS.readFile(`/out/${name}`) as Uint8Array);
  }
  return out;
}

/** The books in a 純純寫作 backup. */
export async function readPureWriter(bytes: Uint8Array): Promise<PwBook[]> {
  const files = await unpack7z(bytes);
  const dbName = [...files.keys()].find((n) => n.endsWith('.db') && n !== 'Assets.db');
  if (!dbName) throw new Error('這不是純純寫作的備份檔（找不到資料庫）。');
  const [{ default: initSqlJs }, { default: sqlWasm }] = await Promise.all([import('sql.js'), import('sql.js/dist/sql-wasm.wasm?url')]);
  const SQL = await initSqlJs({ locateFile: () => sqlWasm });
  const db = new SQL.Database(files.get(dbName)!);
  try {
    const rows = <T>(sql: string): T[] => {
      const res = db.exec(sql)[0];
      if (!res) return [];
      return res.values.map((v) => Object.fromEntries(res.columns.map((c, i) => [c, v[i]])) as T);
    };
    return booksFromRows(
      rows<FolderRow>('select id, name, description, rank, createdTime, deleted from Folder'),
      rows<CategoryRow>('select id, folderId, name, description, rank, orderKey, deleted from Category'),
      rows<ArticleRow>('select id, folderId, categoryId, title, content, rank, orderKey, createTime, updateTime, deleted from Article'),
    );
  } catch (e) {
    throw new Error(`讀不懂這個備份檔的內容（${e instanceof Error ? e.message : String(e)}）。`);
  } finally {
    db.close();
  }
}

export function countOf(books: PwBook[]): { books: number; volumes: number; docs: number } {
  let volumes = 0;
  let docs = 0;
  for (const b of books)
    for (const it of b.items) {
      if (it.kind === 'doc') docs++;
      else {
        volumes++;
        docs += it.volume.docs.length;
      }
    }
  return { books: books.length, volumes, docs };
}
