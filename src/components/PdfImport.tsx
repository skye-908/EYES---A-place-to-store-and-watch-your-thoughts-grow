// 從 PDF 匯入條目: a document of many entries in one format → pages from a template, in
// a collection. What it found and where each part goes is shown, and can be changed, first.
import { useMemo, useState } from 'react';
import { create } from 'zustand';
import { importEntries, titleOf } from '../db/pdfImport';
import { setArchived } from '../db/repo';
import type { Block, Relation, RelationValue } from '../db/schema';
import { allBlocks } from '../lib/blocks';
import { fillBlocks, fillsOf, matchSlots, sourcesOf, templateSlots, TITLE, valueOf } from '../lib/fillTemplate';
import { readEntries, type SplitBy } from '../lib/pdfEntries';
import type { PdfLine } from '../lib/pdfText';
import { openBinaryFiles } from '../lib/platform';
import { htmlToText } from '../lib/sanitize';
import { useSpace } from '../state/space';
import { useUI } from '../state/ui';
import { Modal } from './common';
import { appAlert } from './dialogs';
import { Select } from './Select';
import { tx } from '../i18n';

export interface PdfTarget {
  /** The set or collection. */
  name: string;
  collectionId?: string;
  /** What is in it already (to tell entries that are there). */
  existing: string[];
  typeId: string;
  /** The template new objects get there: null for none. */
  templateId: string | null;
  relations: Record<string, RelationValue>;
}
const usePdfImport = create<{ job: { target: PdfTarget; file: string; lines: PdfLine[] } | null }>(() => ({ job: null }));

/** Pick a PDF and open the import for it. */
export async function importPdfInto(target: PdfTarget): Promise<void> {
  const toast = useUI.getState().showToast;
  const [file] = await openBinaryFiles('any');
  if (!file) return;
  try {
    const bytes = new Uint8Array(file.data);
    if (!String.fromCharCode(...bytes.subarray(0, 1024)).includes('%PDF-')) {
      void appAlert(tx('這不是 PDF 檔。'));
      return;
    }
    toast(tx('正在讀取 PDF…'));
    const { readPdf } = await import('../lib/pdfText');
    const lines = await readPdf(bytes);
    if (!lines.length) {
      void appAlert(tx('這份 PDF 裡沒有文字，可能是掃描或圖片。請先用能辨識文字（OCR）的工具轉換，再匯入。'));
      return;
    }
    useUI.setState({ toast: null });
    usePdfImport.setState({ job: { target, file: file.name, lines } });
  } catch (e) {
    const locked = e instanceof Error && e.name === 'PasswordException';
    void appAlert(locked ? tx('這份 PDF 有密碼保護，請先解除密碼再匯入。') : tx('無法讀取 PDF：{0}', e instanceof Error ? e.message : String(e)));
  }
}

/** Rendered once by the app shell. */
export function PdfImportHost() {
  const job = usePdfImport((s) => s.job);
  return job ? <PdfImport {...job} /> : null;
}

const NO_BLOCKS: Block[] = [];

function PdfImport({ target, file, lines }: { target: PdfTarget; file: string; lines: PdfLine[] }) {
  const ctx = useSpace();
  const close = () => usePdfImport.setState({ job: null });
  const [tplId, setTplId] = useState(target.templateId ?? '');
  const [want, setWant] = useState<SplitBy | undefined>();
  const [title, setTitle] = useState(TITLE);
  /** The person's own choices, over what was matched. */
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [off, setOff] = useState<Record<number, boolean>>({});
  const [shown, setShown] = useState(0);
  const [done, setDone] = useState<number | null>(null);
  const [made, setMade] = useState<string[] | null>(null);

  const templates = ctx.all.filter((o) => o.isTemplate && !o.isArchived && o.typeId === target.typeId);
  const tpl = templates.find((t) => t.id === tplId);
  const type = ctx.types.get(target.typeId);
  const blocks = tpl?.blocks ?? NO_BLOCKS;
  const slots = useMemo(() => {
    const keys = [...new Set([...(type?.relationKeys ?? []), ...(tpl?.extraRelationKeys ?? []), ...Object.keys(tpl?.relations ?? {})])];
    return templateSlots(blocks, keys.map((k) => ctx.relations.get(k)).filter((r): r is Relation => !!r));
  }, [blocks, type, tpl, ctx.relations]);
  const doc = useMemo(() => readEntries(lines, slots.filter((s) => s.kind !== 'placeholder').map((s) => s.name), want), [lines, slots, want]);
  const sources = useMemo(() => sourcesOf(doc.entries, doc.labels), [doc]);
  const nameOf = (id: string): string =>
    id === TITLE ? tx('條目標題') : id === 'quote' ? tx('引號裡的句子') : id === 'paren' ? tx('括號裡的文字') : id.startsWith('line') ? tx('標題下第 {0} 行', id.slice(4)) : id.slice(6);

  const matched = useMemo(
    () =>
      matchSlots(
        sources
          .filter((s) => s.id !== title)
          // The first line under a title is most often the name.
          .map((s) => ({ id: s.id, names: s.id.startsWith('field:') ? [s.id.slice(6)] : s.id === 'line1' ? ['姓名'] : s.id === 'paren' ? ['暱稱'] : s.id === 'quote' ? ['名言'] : [] })),
        slots,
      ),
    [sources, slots, title],
  );
  const ids = sources.map((s) => s.id);
  const map = Object.fromEntries(ids.map((id) => [id, chosen[id] && (slots.some((s) => s.id === chosen[id]) || ['end', 'skip'].includes(chosen[id])) ? chosen[id] : (matched[id] ?? (id === title ? 'skip' : 'end'))]));
  // The pages are named by it; it need not be on them too.
  const there = new Set(target.existing);
  const names = doc.entries.map((e) => titleOf(e, title));
  const on = (i: number) => !(off[i] ?? there.has(names[i]));
  const picked = doc.entries.filter((_, i) => on(i));
  const entry = doc.entries[Math.min(shown, doc.entries.length - 1)];
  const preview = useMemo(() => (entry ? fillBlocks(blocks, fillsOf(entry, map, ids, matched)) : []), [entry, blocks, JSON.stringify(map)]); // eslint-disable-line react-hooks/exhaustive-deps
  const props = entry ? ids.flatMap((id) => (map[id].startsWith('prop:') ? [[slots.find((s) => s.id === map[id])?.name ?? '', valueOf(entry, id)] as const] : [])) : [];

  const run = async () => {
    setDone(0);
    try {
      const r = await importEntries(
        { spaceId: ctx.space.id, typeId: target.typeId, templateId: tpl?.id ?? null, collectionId: target.collectionId, relations: target.relations, entries: picked, title, map, matched, ids },
        setDone,
      );
      setMade(r);
    } catch (e) {
      void appAlert(tx('匯入失敗：{0}', e instanceof Error ? e.message : String(e)));
      setDone(null);
    }
  };

  if (made)
    return (
      <Modal title={tx('從 PDF 匯入條目')} onClose={close}>
        <p>{tx('已把 {0} 個條目加進「{1}」。', made.length, target.name)}</p>
        <div className="row gap end dialog-actions">
          <button
            className="btn"
            onClick={async () => {
              await setArchived(made, true);
              useUI.getState().showToast(tx('已把剛才匯入的 {0} 個條目移到垃圾桶', made.length));
              close();
            }}
          >
            {tx('全部移到垃圾桶')}
          </button>
          <button className="btn primary" onClick={close}>
            {tx('完成')}
          </button>
        </div>
      </Modal>
    );

  const KIND = { heading: tx('標題'), line: tx('欄位'), placeholder: tx('說明文字'), prop: tx('屬性') };
  const places = [
    ...slots.map((s) => ({ value: s.id, label: `${s.name}（${KIND[s.kind]}）` })),
    { value: 'end', label: tx('放在頁面最後') },
    { value: 'skip', label: tx('不匯入') },
  ];
  const BY: Record<SplitBy, string> = { heading: tx('每個標題一個條目'), page: tx('每頁一個條目'), label: tx('每次出現「{0}」一個條目', doc.labels[0] ?? '') };
  const busy = done !== null;

  return (
    <Modal title={tx('從 PDF 匯入條目')} onClose={() => !busy && close()} wide>
      <div className="pdf-import">
        <p className="muted small">{file}</p>
        <div className="pdf-row">
          <span>{tx('範本')}</span>
          <Select
            ariaLabel={tx('範本')}
            value={tpl?.id ?? ''}
            options={[...templates.map((t) => ({ value: t.id, label: t.name || tx('未命名範本') })), { value: '', label: tx('空白') }]}
            onChange={(v) => {
              setTplId(v);
              setChosen({});
            }}
          />
        </div>
        <div className="pdf-row">
          <span>{tx('分段方式')}</span>
          <Select ariaLabel={tx('分段方式')} value={doc.by} options={doc.ways.map((w) => ({ value: w.by, label: `${BY[w.by]}（${w.count}）` }))} onChange={(v) => { setWant(v); setOff({}); setShown(0); setTitle(TITLE); }} />
        </div>
        <div className="pdf-row">
          <span>{tx('頁面名稱')}</span>
          <Select ariaLabel={tx('頁面名稱')} value={title} options={sources.map((s) => ({ value: s.id, label: `${nameOf(s.id)}：${s.sample.slice(0, 24)}` }))} onChange={(v) => { setTitle(v); setOff({}); }} />
        </div>

        <h4>{tx('PDF 的內容放到範本的哪裡')}</h4>
        <ul className="pdf-map">
          {sources
            .filter((s) => s.id !== title)
            .map((s) => (
              <li key={s.id}>
                <span className="pdf-source">
                  <b>{nameOf(s.id)}</b>
                  <span className="muted small ellipsis">{s.sample}</span>
                  {s.count < doc.entries.length && <span className="muted small">{tx('{0} 個條目有', s.count)}</span>}
                </span>
                <Select ariaLabel={tx('「{0}」放到', nameOf(s.id))} value={map[s.id]} options={places} onChange={(v) => setChosen({ ...chosen, [s.id]: v })} className={map[s.id] === 'end' || map[s.id] === 'skip' ? 'loose' : ''} />
              </li>
            ))}
        </ul>

        {entry && (
          <>
            <h4 className="pdf-preview-head">
              <span className="grow">{tx('預覽（{0} / {1}）', Math.min(shown, doc.entries.length - 1) + 1, doc.entries.length)}</span>
              <button className="btn small" disabled={shown <= 0} onClick={() => setShown(shown - 1)}>
                {tx('上一個')}
              </button>
              <button className="btn small" disabled={shown >= doc.entries.length - 1} onClick={() => setShown(shown + 1)}>
                {tx('下一個')}
              </button>
            </h4>
            <div className="pdf-preview">
              <p className="pdf-name">{titleOf(entry, title)}</p>
              {props.map(([n, v]) => (
                <p key={n} className="muted">
                  {n}：{[v.inline, ...v.body].filter(Boolean).join(' ')}
                </p>
              ))}
              {allBlocks(preview).map((b) => {
                const text = htmlToText(b.text);
                return text.trim() ? (
                  <p key={b.id} className={`pb-${b.type}`}>
                    {text}
                  </p>
                ) : null;
              })}
            </div>
          </>
        )}

        <details>
          <summary>{tx('選擇要匯入的條目（{0} / {1}）', picked.length, doc.entries.length)}</summary>
          <div className="row gap wrap pdf-all">
            <button className="btn small" onClick={() => setOff(Object.fromEntries(doc.entries.map((_, i) => [i, false])))}>
              {tx('全選')}
            </button>
            <button className="btn small" onClick={() => setOff(Object.fromEntries(doc.entries.map((_, i) => [i, true])))}>
              {tx('全不選')}
            </button>
          </div>
          {names.map((n, i) => (
            <label key={i} className="check-line">
              <input type="checkbox" checked={on(i)} onChange={(e) => setOff({ ...off, [i]: !e.target.checked })} /> {n || tx('未命名')}
              {there.has(n) && <span className="muted small">{tx('（已有同名條目）')}</span>}
            </label>
          ))}
        </details>

        <div className="row gap end dialog-actions">
          <button className="btn" disabled={busy} onClick={close}>
            {tx('取消')}
          </button>
          <button className="btn primary" disabled={busy || !picked.length} onClick={() => void run()}>
            {busy ? tx('正在匯入… {0} / {1}', done, picked.length) : tx('匯入 {0} 個條目', picked.length)}
          </button>
        </div>
      </div>
    </Modal>
  );
}
