// Blocks beyond plain text: files and images, tables, LaTeX, embeds, bookmarks and
// a table of contents. (Columns live in BlockEditor, since they nest the editor.)

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import type { Block } from '../../db/schema';
import { addFile } from '../../db/repo';
import { CODE_EMBEDS, PROCESSOR_LABEL, RENDERED_CODE_EMBEDS, embedFrame } from '../../lib/embeds';
import { fileKind, formatSize } from '../../lib/files';
import { allBlocks } from '../../lib/blocks';
import { openBinaryFiles, saveBinaryFile, type PickKind } from '../../lib/platform';
import { escapeHtml, htmlToText } from '../../lib/sanitize';
import { useSpace } from '../../state/space';
import { useUI } from '../../state/ui';
import { EmoText, Icon, ObjIcon, relativeTime } from '../common';
import { openProps } from '../ObjectOpen';
import { dayKey, readActivity } from '../../lib/activity';
import { useFile } from '../useFile';
export { useFile };
import { insertHtmlAtCaret, placeCaret } from './caret';
import { Editable } from './Editable';
import { appAlert } from '../dialogs';
import { isDaily } from '../../lib/tasks';
import { tx } from '../../i18n';

export type Patch = (patch: Partial<Block> | ((b: Block) => Partial<Block>)) => void;

interface BlockProps {
  block: Block;
  patch: Patch;
  onRemove: () => void;
}

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/** A caption or other small rich text inside a block, edited on its own. */
function SubText({ id, html, placeholder, className, onChange }: { id: string; html: string; placeholder: string; className?: string; onChange: (html: string) => void }) {
  return (
    <Editable
      html={html}
      className={`sub-text ${className ?? ''}`}
      placeholder={placeholder}
      blockId={id}
      onChange={(_id, v) => onChange(v)}
      onKeyDown={(_id, e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onFocus={() => {}}
    />
  );
}

// ---------------------------------------------------------------- files

const KIND_LABEL: Record<PickKind, string> = { image: tx('圖片'), video: tx('影片'), audio: tx('音訊'), any: tx('檔案') };

/** Store picked files and return blocks for them. */
export async function filesToBlocks(spaceId: string, files: { name: string; mime: string; data: ArrayBuffer }[]): Promise<Block[]> {
  const out: Block[] = [];
  for (const f of files) {
    const fileId = await addFile(spaceId, f.name, f.mime, f.data);
    out.push({ id: `b_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`, type: 'file', text: '', fileId });
  }
  return out;
}

export function FileBlock({ block: b, patch, onRemove }: BlockProps) {
  const space = useSpace();
  const showToast = useUI((s) => s.showToast);
  const { file, url, loading } = useFile(b.fileId);
  const [urlInput, setUrlInput] = useState('');
  const kind = (b.processor as PickKind | undefined) ?? 'any';

  const pick = async () => {
    try {
      const [f] = await openBinaryFiles(kind);
      if (!f) return;
      const fileId = await addFile(space.space.id, f.name, f.mime, f.data);
      patch({ fileId, url: undefined });
    } catch (e) {
      void appAlert(tx('無法讀取檔案：{0}', e instanceof Error ? e.message : String(e)));
    }
  };
  const download = async () => {
    if (!file) return;
    try {
      if (await saveBinaryFile(file.name, file.data, file.mime)) showToast(tx('已另存檔案'));
    } catch (e) {
      void appAlert(tx('另存失敗：{0}', e instanceof Error ? e.message : String(e)));
    }
  };

  if (!b.fileId && !b.url) {
    return (
      <div className="file-empty" contentEditable={false}>
        <button className="btn small" onClick={() => void pick()}>
          <Icon name="export" size={14} /> {tx('上傳')}{KIND_LABEL[kind]}
        </button>
        <span className="muted small">{tx('或')}</span>
        <input
          className="input small grow"
          placeholder={tx('貼上網址')}
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          onKeyDown={(e) => {
            stop(e);
            if (e.key === 'Enter' && /^https?:\/\//.test(urlInput.trim())) patch({ url: urlInput.trim() });
          }}
        />
        <button className="icon-btn small" aria-label={tx('移除區塊')} onClick={onRemove}>
          <Icon name="close" size={14} />
        </button>
      </div>
    );
  }
  if (loading) return <div className="file-card muted">{tx('讀取中…')}</div>;
  if (b.fileId && !file) return <div className="file-card missing">{tx('找不到檔案（可能尚未從其他裝置匯入）')}</div>;

  const mime = file?.mime ?? guessMimeFromUrl(b.url ?? '');
  const src = url ?? b.url ?? '';
  const name = file?.name ?? b.url ?? '';
  const k = fileKind(mime);
  const caption = <SubText id={`${b.id}:caption`} html={b.text} placeholder={tx('新增說明…')} className="file-caption" onChange={(text) => patch({ text })} />;

  if (k === 'image') {
    return (
      <figure className={`file-image align-${b.align ?? 'center'}`} contentEditable={false}>
        <div className="file-image-box" style={{ width: `${b.width ?? 100}%` }}>
          <img src={src} alt={htmlToText(b.text) || name} loading="lazy" />
          <div className="file-tools">
            {[25, 50, 75, 100].map((w) => (
              <button key={w} className={`chip small ${(b.width ?? 100) === w ? 'on' : ''}`} onClick={() => patch({ width: w })}>
                {w}%
              </button>
            ))}
            {file && (
              <button className="icon-btn small" aria-label={tx('另存檔案')} title={tx('另存檔案')} onClick={() => void download()}>
                <Icon name="export" size={14} />
              </button>
            )}
          </div>
        </div>
        {caption}
      </figure>
    );
  }
  if (k === 'video' || k === 'audio') {
    return (
      <figure className="file-media" contentEditable={false}>
        {k === 'video' ? <video src={src} controls preload="metadata" /> : <audio src={src} controls preload="metadata" />}
        {caption}
      </figure>
    );
  }
  return (
    <figure className="file-media" contentEditable={false}>
      <div className="file-card">
        <span className="file-icon">{k === 'pdf' ? '📕' : '📎'}</span>
        <span className="file-main">
          <span className="file-name ellipsis">{name}</span>
          <span className="muted small">{file ? `${formatSize(file.size)} · ${mime}` : tx('外部檔案')}</span>
        </span>
        {file ? (
          <>
            {k === 'pdf' && url && (
              <a className="btn small" href={url} target="_blank" rel="noopener noreferrer">
                {tx('開啟')}
              </a>
            )}
            <button className="btn small" onClick={() => void download()}>
              {tx('另存')}
            </button>
          </>
        ) : (
          <a className="btn small" href={b.url} target="_blank" rel="noopener noreferrer">
            {tx('開啟')}
          </a>
        )}
      </div>
      {caption}
    </figure>
  );
}

function guessMimeFromUrl(url: string): string {
  const ext = url.split(/[?#]/)[0].split('.').pop()?.toLowerCase() ?? '';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif'].includes(ext)) return 'image/' + (ext === 'jpg' ? 'jpeg' : ext === 'svg' ? 'svg+xml' : ext);
  if (['mp4', 'webm', 'mov'].includes(ext)) return 'video/mp4';
  if (['mp3', 'm4a', 'wav', 'ogg'].includes(ext)) return 'audio/mpeg';
  if (ext === 'pdf') return 'application/pdf';
  return 'application/octet-stream';
}

// ---------------------------------------------------------------- table

export function TableBlock({ block: b, patch, onRemove }: BlockProps) {
  const rows = b.rows?.length ? b.rows : [['', ''], ['', '']];
  const cols = Math.max(...rows.map((r) => r.length));
  const [cell, setCell] = useState<{ r: number; c: number } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const cellId = (r: number, c: number) => `${b.id}:${r}:${c}`;

  const setRows = (fn: (rows: string[][]) => string[][]) =>
    patch((cur) => {
      const base = cur.rows?.length ? cur.rows : [['', ''], ['', '']];
      const width = Math.max(...base.map((r) => r.length));
      return { rows: fn(base.map((r) => [...r, ...Array(width - r.length).fill('')])) };
    });
  // Move focus right away when the cell exists, so the next keystrokes land there;
  // a new row's cell appears after the next render.
  const focusCell = (r: number, c: number) => {
    const find = () => wrap.current?.querySelector<HTMLElement>(`[data-block-id="${cellId(r, c)}"]`);
    const el = find();
    if (el) placeCaret(el, 'end');
    else
      requestAnimationFrame(() => {
        const later = find();
        if (later) placeCaret(later, 'end');
      });
  };

  const onKey = (r: number, c: number, e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const i = r * cols + c + (e.shiftKey ? -1 : 1);
      if (i < 0) return;
      if (i >= rows.length * cols) {
        flushSync(() => setRows((rs) => [...rs, Array(cols).fill('')]));
        focusCell(rows.length, 0);
      } else focusCell(Math.floor(i / cols), i % cols);
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (r + 1 >= rows.length) flushSync(() => setRows((rs) => [...rs, Array(cols).fill('')]));
      focusCell(r + 1, c);
    } else if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault();
      insertHtmlAtCaret('<br>');
      e.currentTarget.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };

  const tools: [string, string, () => void, boolean?][] = cell
    ? [
        [tx('上方插入列'), '↑+', () => setRows((rs) => [...rs.slice(0, cell.r), Array(cols).fill(''), ...rs.slice(cell.r)])],
        [tx('下方插入列'), '↓+', () => setRows((rs) => [...rs.slice(0, cell.r + 1), Array(cols).fill(''), ...rs.slice(cell.r + 1)])],
        [tx('左側插入欄'), '←+', () => setRows((rs) => rs.map((row) => [...row.slice(0, cell.c), '', ...row.slice(cell.c)]))],
        [tx('右側插入欄'), '→+', () => setRows((rs) => rs.map((row) => [...row.slice(0, cell.c + 1), '', ...row.slice(cell.c + 1)]))],
        [tx('刪除此列'), tx('−列'), () => rows.length > 1 && setRows((rs) => rs.filter((_, i) => i !== cell.r)), rows.length <= 1],
        [tx('刪除此欄'), tx('−欄'), () => cols > 1 && setRows((rs) => rs.map((row) => row.filter((_, i) => i !== cell.c))), cols <= 1],
      ]
    : [];

  return (
    <div
      className="table-block"
      contentEditable={false}
      ref={wrap}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setCell(null)}
      onCopy={stop}
      // Multi-line paste stays inside the cell, as line breaks.
    >
      <div className="table-tools" onMouseDown={(e) => e.preventDefault()}>
        {tools.map(([title, label, fn, disabled]) => (
          <button key={title} className="chip small" title={title} aria-label={title} disabled={disabled} onClick={fn}>
            {label}
          </button>
        ))}
        <span className="grow" />
        <button className={`chip small ${b.headerRow ? 'on' : ''}`} onClick={() => patch((cur) => ({ headerRow: !cur.headerRow }))}>
          {tx('標題列')}
        </button>
        <button className="icon-btn small" aria-label={tx('刪除表格')} title={tx('刪除表格')} onClick={onRemove}>
          <Icon name="bin" size={14} />
        </button>
      </div>
      <div className="table-scroll">
        <table className={b.headerRow ? 'has-header' : ''}>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {Array.from({ length: cols }, (_, c) => (
                  <td key={c} className={cell?.r === r && cell?.c === c ? 'on' : ''}>
                    <Editable
                      html={row[c] ?? ''}
                      className="cell"
                      placeholder=""
                      blockId={cellId(r, c)}
                      onChange={(_id, html) => setRows((rs) => rs.map((x, i) => (i === r ? x.map((v, j) => (j === c ? html : v)) : x)))}
                      onKeyDown={(_id, e) => onKey(r, c, e)}
                      onFocus={() => setCell({ r, c })}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Multi-line paste inside a table cell keeps the lines in that cell. */
export function pasteLinesInCell(ev: Event): boolean {
  const target = ev.target as HTMLElement;
  if (!target.classList?.contains('cell')) return false;
  const text = (ev as CustomEvent<string>).detail;
  insertHtmlAtCaret(text.replace(/\r/g, '').split('\n').map(escapeHtml).join('<br>'));
  target.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

// ---------------------------------------------------------------- latex

type Katex = typeof import('katex').default;
let katexP: Promise<Katex> | null = null;
const loadKatex = () =>
  (katexP ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([k]) => k.default));

/** TeX rendered with KaTeX (bundled, works offline). */
export function Tex({ source, display = true }: { source: string; display?: boolean }) {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void loadKatex().then((k) => {
      if (live) setHtml(k.renderToString(source || '\\;', { displayMode: display, throwOnError: false, trust: false }));
    });
    return () => {
      live = false;
    };
  }, [source, display]);
  if (html === null) return <span className="muted">…</span>;
  return <span className="tex" dangerouslySetInnerHTML={{ __html: html }} />;
}

export function LatexBlock({ block: b, patch }: BlockProps) {
  const [editing, setEditing] = useState(!b.text);
  const [src, setSrc] = useState(htmlToText(b.text));
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!editing) setSrc(htmlToText(b.text));
  }, [b.text, editing]);
  useEffect(() => {
    if (editing) area.current?.focus();
  }, [editing]);
  const done = () => {
    setEditing(false);
    patch({ text: escapeHtml(src) });
  };
  return (
    <div className={`latex-block align-${b.align ?? 'center'}`} contentEditable={false}>
      {editing ? (
        <div className="latex-edit">
          <textarea
            ref={area}
            className="input mono"
            value={src}
            rows={Math.min(10, Math.max(2, src.split('\n').length))}
            placeholder={tx('輸入 LaTeX，例如 E = mc^2')}
            aria-label="LaTeX"
            onChange={(e) => setSrc(e.target.value)}
            onBlur={done}
            onKeyDown={(e) => {
              stop(e);
              if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) done();
            }}
          />
          <div className="latex-preview">
            <Tex source={src} />
          </div>
        </div>
      ) : (
        <button className="latex-view" onClick={() => setEditing(true)} title={tx('點擊編輯')}>
          <Tex source={src} />
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- embeds

type Mermaid = typeof import('mermaid').default;
let mermaidP: Promise<Mermaid> | null = null;
let mermaidSeq = 0;
async function renderMermaid(code: string): Promise<string> {
  mermaidP ??= import('mermaid').then((m) => m.default);
  const mm = await mermaidP;
  // Draw with the app's own colours, so diagrams match the light and dark themes.
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  const dark = document.documentElement.dataset.theme === 'dark';
  mm.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    fontFamily: v('--font') || 'inherit',
    themeVariables: {
      darkMode: dark,
      background: v('--bg'),
      primaryColor: v('--panel'),
      primaryTextColor: v('--text'),
      primaryBorderColor: v('--accent'),
      secondaryColor: v('--side'),
      tertiaryColor: v('--hover'),
      lineColor: v('--text-2'),
      textColor: v('--text'),
    },
  });
  const { svg } = await mm.render(`mermaid-${++mermaidSeq}`, code);
  return svg;
}

function MermaidView({ code }: { code: string }) {
  const [out, setOut] = useState<{ svg?: string; error?: string } | null>(null);
  useEffect(() => {
    let live = true;
    if (!code.trim()) return setOut({ error: tx('尚無內容') });
    renderMermaid(code).then(
      (svg) => live && setOut({ svg }),
      (e) => live && setOut({ error: e instanceof Error ? e.message.split('\n')[0] : String(e) }),
    );
    return () => {
      live = false;
    };
  }, [code]);
  if (!out) return <div className="muted small">{tx('繪製中…')}</div>;
  if (out.error) return <div className="embed-error small">{tx('無法繪製：')}{out.error}</div>;
  return <div className="mermaid-view" dangerouslySetInnerHTML={{ __html: out.svg! }} />;
}

export function EmbedBlock({ block: b, patch, onRemove }: BlockProps) {
  const online = useOnline();
  const isCode = !!b.processor && CODE_EMBEDS.has(b.processor);
  const [editing, setEditing] = useState(isCode ? !b.text : !b.url);
  const [draft, setDraft] = useState(isCode ? htmlToText(b.text) : (b.url ?? ''));

  if (isCode) {
    const code = htmlToText(b.text);
    const label = PROCESSOR_LABEL[b.processor!] ?? b.processor;
    return (
      <div className="embed-block" contentEditable={false}>
        <div className="embed-head">
          <span className="muted small">{label}</span>
          <span className="grow" />
          <button className="chip small" onClick={() => setEditing(!editing)}>
            {editing ? tx('完成') : tx('編輯')}
          </button>
        </div>
        {editing && (
          <textarea
            className="input mono"
            rows={Math.min(14, Math.max(4, draft.split('\n').length))}
            value={draft}
            aria-label={tx('{0} 程式碼', label)}
            placeholder={b.processor === 'mermaid' ? tx('graph TD\n  A[想法] --> B[成長]') : ''}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => patch({ text: escapeHtml(draft) })}
            onKeyDown={stop}
          />
        )}
        {RENDERED_CODE_EMBEDS.has(b.processor!) ? (
          <MermaidView code={editing ? draft : code} />
        ) : (
          !editing && <pre className="embed-code mono">{code}</pre>
        )}
      </div>
    );
  }

  if (editing) {
    return (
      <div className="file-empty" contentEditable={false}>
        <input
          className="input small grow"
          placeholder={tx('貼上要嵌入的網址（YouTube、Spotify、Figma、Google 地圖…）')}
          value={draft}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            stop(e);
            if (e.key === 'Enter' && /^https?:\/\//.test(draft.trim())) {
              patch({ url: draft.trim(), processor: embedFrame(draft)?.processor });
              setEditing(false);
            }
          }}
        />
        <button className="icon-btn small" aria-label={tx('移除區塊')} onClick={onRemove}>
          <Icon name="close" size={14} />
        </button>
      </div>
    );
  }

  const frame = embedFrame(b.url ?? '');
  const tools = (
    <div className="embed-head">
      <span className="muted small">{frame?.label ?? tx('連結')}</span>
      <a className="small ellipsis embed-url" href={b.url} target="_blank" rel="noopener noreferrer">
        {b.url}
      </a>
      <span className="grow" />
      <button className="chip small" onClick={() => setEditing(true)}>
        {tx('更換')}
      </button>
    </div>
  );
  if (!frame) {
    return (
      <div className="embed-block" contentEditable={false}>
        {tools}
      </div>
    );
  }
  return (
    <div className="embed-block" contentEditable={false}>
      {tools}
      {online ? (
        <iframe
          className="embed-frame"
          src={frame.src}
          title={frame.label}
          style={frame.height ? { height: frame.height } : { aspectRatio: '16 / 9' }}
          sandbox="allow-scripts allow-same-origin allow-popups allow-presentation allow-forms"
          allow="fullscreen; encrypted-media; picture-in-picture"
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : (
        <div className="embed-offline muted">{tx('離線中：連上網路後會顯示')} {frame.label} {tx('內容')}</div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- bookmark

export function BookmarkBlock({ block: b, patch, onRemove }: BlockProps) {
  const [draft, setDraft] = useState('');
  if (!b.url) {
    return (
      <div className="file-empty" contentEditable={false}>
        <input
          className="input small grow"
          placeholder={tx('貼上網址建立書籤')}
          value={draft}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            stop(e);
            if (e.key === 'Enter' && /^https?:\/\//.test(draft.trim())) patch({ url: draft.trim() });
          }}
        />
        <button className="icon-btn small" aria-label={tx('移除區塊')} onClick={onRemove}>
          <Icon name="close" size={14} />
        </button>
      </div>
    );
  }
  let host = b.url;
  try {
    host = new URL(b.url).hostname;
  } catch {
    /* keep the raw text */
  }
  return (
    <div className="bookmark-card" contentEditable={false}>
      <div className="bookmark-main">
        <SubText id={`${b.id}:title`} html={b.text} placeholder={tx('書籤標題')} className="bookmark-title" onChange={(text) => patch({ text })} />
        <SubText id={`${b.id}:desc`} html={b.desc ?? ''} placeholder={tx('描述')} className="bookmark-desc" onChange={(desc) => patch({ desc })} />
        <a className="bookmark-url small" href={b.url} target="_blank" rel="noopener noreferrer">
          🔗 {host}
        </a>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- table of contents

/** 目錄 blocks opened this session (they start folded). */
const openTocs = new Set<string>();

/** 目錄: the page's headings, made from them as they change; folded until opened. */
export function TocBlock({ id, blocks }: { id: string; blocks: Block[] }) {
  const heads = allBlocks(blocks).filter((x) => x.type === 'h1' || x.type === 'h2' || x.type === 'h3');
  const [open, setOpenState] = useState(() => openTocs.has(id));
  const setOpen = (v: boolean) => {
    if (v) openTocs.add(id);
    else openTocs.delete(id);
    setOpenState(v);
  };
  const go = (hid: string) => {
    const el = document.querySelector<HTMLElement>(`.editor [data-block-id="${hid}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    placeCaret(el, 'end');
  };
  return (
    <nav className={`toc-block ${open ? 'open' : ''}`} contentEditable={false} aria-label={tx('目錄')}>
      <button className="toc-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="chevron" size={12} />
        <span>{tx('目錄')}</span>
        <span className="toc-count">{heads.length}</span>
      </button>
      {open &&
        (heads.length === 0 ? (
          <span className="muted small toc-empty">{tx('新增標題後，目錄會顯示在這裡')}</span>
        ) : (
          <div className="toc-list">
            {heads.map((h) => (
              <button key={h.id} className={`toc-item toc-${h.type}`} onClick={() => go(h.id)}>
                {htmlToText(h.text) || tx('未命名標題')}
              </button>
            ))}
          </div>
        ))}
    </nav>
  );
}


// ---------------------------------------------------------------- number bar

/** 數字條: a number between a lower and an upper limit, shown as the number and a bar. */
export function ProgressBlock({ block: b, patch }: BlockProps) {
  const min = b.min ?? 0;
  const max = b.max ?? 100;
  const value = b.value ?? min;
  const span = max - min;
  const pct = span > 0 ? Math.max(0, Math.min(100, ((value - min) / span) * 100)) : 0;
  const [edit, setEdit] = useState(false);
  const num = (v: string, fallback: number) => {
    const n = Number(v);
    return v.trim() !== '' && Number.isFinite(n) ? n : fallback;
  };
  return (
    <div className="progress-block" contentEditable={false} onKeyDown={stop}>
      <div className="progress-top">
        <SubText id={`${b.id}:label`} html={b.text} placeholder={tx('名稱')} className="progress-label" onChange={(text) => patch({ text })} />
        <input
          key={`v${value}`}
          className="progress-value"
          type="number"
          inputMode="decimal"
          aria-label={tx('數值')}
          defaultValue={value}
          onBlur={(e) => {
            const n = num(e.target.value, value);
            if (n !== value) patch({ value: n });
          }}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        <button className={`icon-btn tiny ${edit ? 'on' : ''}`} aria-label={tx('設定上下限')} title={tx('設定上下限')} onClick={() => setEdit(!edit)}>
          <Icon name="settings" size={13} />
        </button>
      </div>
      <div
        className="progress-track"
        role="meter"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-label={htmlToText(b.text) || tx('數字條')}
      >
        <div className={`progress-fill ${value > max || value < min ? 'over' : ''}`} style={{ width: `${pct}%` }} />
      </div>
      {edit && (
        <div className="progress-limits">
          <label>
            {tx('下限')}
            <input
              className="input"
              type="number"
              inputMode="decimal"
              aria-label={tx('下限')}
              defaultValue={min}
              onBlur={(e) => patch({ min: num(e.target.value, min) })}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
          </label>
          <label>
            {tx('上限')}
            <input
              className="input"
              type="number"
              inputMode="decimal"
              aria-label={tx('上限')}
              defaultValue={max}
              onBlur={(e) => patch({ max: num(e.target.value, max) })}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
          </label>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- recent edits, favourites

/** 最近編輯 / 我的最愛: the space's latest edited (or favourite) objects, as a list. */
export function ObjectListBlock({ block: b, patch }: BlockProps) {
  const space = useSpace();
  const limit = b.limit ?? 8;
  const live = space.all.filter((o) => !o.isArchived && !o.isTemplate && !o.isHome);
  const list = b.type === 'favorites' ? live.filter((o) => o.isFavorite) : // Ticking the daily tasks off would fill it every day.
    live.filter((o) => !isDaily(o)).sort((x, y) => y.updatedAt - x.updatedAt);
  const shown = list.slice(0, limit);
  return (
    <div className="objlist-block" contentEditable={false}>
      <div className="objlist-head">
        <span className="objlist-title"><EmoText text={b.type === 'favorites' ? tx('⭐ 我的最愛') : tx('🕘 最近編輯')} /></span>
        <label className="muted small objlist-limit">
          {tx('顯示')}
          <input
            key={limit}
            className="input"
            type="number"
            min={1}
            inputMode="numeric"
            aria-label={tx('顯示數目')}
            defaultValue={limit}
            onBlur={(e) => {
              const n = Math.max(1, Math.round(Number(e.target.value) || limit));
              if (n !== limit) patch({ limit: n });
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
          {tx('個')}
        </label>
      </div>
      <div className="home-list">
        {shown.map((o) => {
          const type = space.typeOf(o);
          return (
            <button key={o.id} className="home-row" {...openProps(o.id)}>
              <ObjIcon obj={o} type={type} />
              <span className="ellipsis grow">{o.name || (type?.layout === 'note' ? htmlToText(o.blocks[0]?.text ?? '').slice(0, 80) : '') || tx('未命名')}</span>
              <span className="muted small hide-narrow">{type?.name}</span>
              <span className="muted small">{relativeTime(o.updatedAt)}</span>
            </button>
          );
        })}
        {shown.length === 0 && <div className="menu-empty">{b.type === 'favorites' ? tx('還沒有最愛的物件') : tx('還沒有物件')}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 編輯紀錄

/** A month as a small calendar without day numbers: darker = more edited that day. */
export function ActivityBlock() {
  const space = useSpace();
  const data = readActivity(space.home);
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [by, setBy] = useState<'items' | 'chars'>('items');
  const y = month.getFullYear();
  const m = month.getMonth();
  const days = new Date(y, m + 1, 0).getDate();
  const lead = (new Date(y, m, 1).getDay() + 6) % 7; // weeks start on Monday
  const today = dayKey(Date.now());
  const cells = Array.from({ length: days }, (_, i) => {
    const key = dayKey(new Date(y, m, i + 1).getTime());
    return { key, ...(data.get(key) ?? { items: 0, chars: 0 }) };
  });
  const max = Math.max(1, ...cells.map((c) => c[by]));
  const level = (v: number) => (v <= 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)));
  const total = cells.reduce((a, c) => ({ items: a.items + c.items, chars: a.chars + c.chars }), { items: 0, chars: 0 });
  const todayAct = data.get(today) ?? { items: 0, chars: 0 };
  const isThisMonth = y === new Date().getFullYear() && m === new Date().getMonth();
  return (
    <div className="activity-block" contentEditable={false}>
      <div className="objlist-head">
        <span className="objlist-title"><EmoText text={tx('🗓️ 編輯紀錄')} /></span>
        <div className="seg small" role="group" aria-label={tx('以條目或字數計')}>
          <button className={by === 'items' ? 'on' : ''} aria-pressed={by === 'items'} onClick={() => setBy('items')}>
            {tx('條目')}
          </button>
          <button className={by === 'chars' ? 'on' : ''} aria-pressed={by === 'chars'} onClick={() => setBy('chars')}>
            {tx('字數')}
          </button>
        </div>
      </div>
      <div className="activity-body">
        <div className="activity-cal">
          <div className="activity-month">
            <button className="icon-btn tiny" aria-label={tx('上個月')} onClick={() => setMonth(new Date(y, m - 1, 1))}>
              ‹
            </button>
            <span>
              {y} {tx('年')} {m + 1} {tx('月')}
            </span>
            <button className="icon-btn tiny" aria-label={tx('下個月')} disabled={isThisMonth} onClick={() => setMonth(new Date(y, m + 1, 1))}>
              ›
            </button>
          </div>
          <div className="activity-grid" role="grid" aria-label={tx('{0} 年 {1} 月的編輯紀錄', y, m + 1)}>
            {[tx('一'), tx('二'), tx('三'), tx('四'), tx('五'), tx('六'), tx('日')].map((d) => (
              <span key={d} className="activity-dow">
                {d}
              </span>
            ))}
            {Array.from({ length: lead }, (_, i) => (
              <span key={`e${i}`} />
            ))}
            {cells.map((c) => (
              <span
                key={c.key}
                className={`activity-day l${level(c[by])} ${c.key === today ? 'today' : ''}`}
                title={tx('{0}：{1} 個條目、{2} 字', c.key, c.items, c.chars)}
                aria-label={tx('{0}：{1} 個條目、{2} 字', c.key, c.items, c.chars)}
                role="gridcell"
              />
            ))}
          </div>
        </div>
        <div className="activity-stats">
          <div>
            <b>{todayAct.items}</b> {tx('個條目 ·')} <b>{todayAct.chars}</b> {tx('字')}
            <span className="muted small">{tx('今天')}</span>
          </div>
          <div>
            <b>{total.items}</b> {tx('個條目 ·')} <b>{total.chars}</b> {tx('字')}
            <span className="muted small">{m + 1} {tx('月')}</span>
          </div>
          <div className="activity-legend muted small">
            {tx('少')}
            {[0, 1, 2, 3, 4].map((l) => (
              <span key={l} className={`activity-day l${l}`} />
            ))}
            {tx('多')}
          </div>
        </div>
      </div>
    </div>
  );
}
