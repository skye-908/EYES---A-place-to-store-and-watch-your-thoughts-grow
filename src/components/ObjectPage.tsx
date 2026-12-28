import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { EyesObject, Relation } from '../db/schema';
import {
  addToCollection,
  addWidget,
  createObject,
  deleteForever,
  duplicateObject,
  importPureWriterBooks,
  pinToHome,
  setArchived,
  setAsDefaultTemplate,
  setRelationValue,
  touchOpened,
  updateObject,
} from '../db/repo';
import { blocksToMarkdown } from '../db/backup';
import { db } from '../db/db';
import { allBlocks, withoutMarks } from '../lib/blocks';
import { saveTextFile, safeFileName } from '../lib/platform';
import { useSpace } from '../state/space';
import { navigate, openObject, pageBack } from '../state/router';
import { BrowsePanel } from './BrowsePanel';
import { useUI } from '../state/ui';
import { COVERS, Cover, EmoText, EmojiPicker, Icon, MenuList, ObjIcon, Popover, coverStyle, relativeTime, usePopover, type MenuItem } from './common';
import { openProps } from './ObjectOpen';
import { BlockEditor } from './editor/BlockEditor';
import { SetView, displayName } from './sets/SetView';
import { RelationsPanel } from './RelationsPanel';
import { ValueEditor } from './RelationValue';
import { TopBar } from './TopBar';
import { appAlert, appConfirm } from './dialogs';
import { openBinaryFiles } from '../lib/platform';
import { useBrowse } from '../state/browse';
import { takeSwipeEntry, useSwipeNav } from './swipeNav';
import { openVersionHistory } from './VersionHistory';
import { openWordCount } from './WordCount';
import { openWordColors } from './WordColors';
import { TemplateBar } from './TemplateBar';
import { TaskBar } from './Tasks';
import { getValue } from '../lib/query';
import { isDone } from '../lib/tasks';
import { tx } from '../i18n';

export function ObjectPage({ id }: { id: string }) {
  const space = useSpace();
  const obj = space.objects.get(id);
  const relationsOpen = useUI((s) => s.relationsPanel);

  useEffect(() => {
    if (obj) void touchOpened(obj.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!obj) {
    return (
      <div className="main">
        <TopBar />
        <div className="center-msg">
          <p>{tx('找不到這個物件，可能已被永久刪除或屬於其他空間。')}</p>
          <button className="btn" onClick={() => navigate({ name: 'home' })}>
            {tx('回到首頁')}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="main with-panel">
      <div className="main-col">
        <TopBar obj={obj} />
        {/* Keyed by the object: another page starts at its top, not where the last one was scrolled to. */}
        <SwipePage key={obj.id} id={obj.id}>
          <ObjectBody obj={obj} />
        </SwipePage>
        <BrowseBar id={obj.id} />
      </div>
      {relationsOpen && <RelationsPanel obj={obj} />}
    </div>
  );
}

/** Lists the app makes itself, as long as the page is linked (pages from Anytype have them under the title). */
const LINK_LISTS = ['links', 'backlinks'];

/** One of them under the title: only how many, until it is opened. */
function FoldedLinks({ obj, rel }: { obj: EyesObject; rel: Relation }) {
  const ctx = useSpace();
  const [open, setOpen] = useState(false);
  const ids = getValue(obj, rel.key, ctx);
  const n = Array.isArray(ids) ? ids.filter((id) => ctx.objects.has(id)).length : 0;
  if (!n) return null;
  return (
    <div className={`featured-item featured-links ${open ? 'open' : ''}`}>
      <button className="value" aria-expanded={open} onClick={() => setOpen(!open)}>
        {rel.name} {n}
        <span className={`tree-toggle ${open ? 'open' : ''}`}>
          <Icon name="chevron" size={11} />
        </span>
      </button>
      {open && <ValueEditor obj={obj} rel={rel} />}
    </div>
  );
}

function ObjectBody({ obj }: { obj: EyesObject }) {
  const space = useSpace();
  const type = space.typeOf(obj);
  const layout = type?.layout ?? 'basic';
  const iconPop = usePopover();
  const coverPop = usePopover();
  const isNew = Date.now() - obj.createdAt < 4000 && !obj.name;
  const backlinks = (space.backlinks.get(obj.id) ?? []).map((id) => space.objects.get(id)).filter((o): o is EyesObject => !!o);
  const featured = obj.featuredKeys
    .filter((k) => k !== 'description')
    .map((k) => space.relations.get(k))
    .filter((r): r is Relation => !!r);
  const showDescription = obj.featuredKeys.includes('description');
  const isSet = layout === 'set' || layout === 'collection';

  return (
    <div className={`page layout-${layout} ${obj.cover ? 'has-cover' : ''}`}>
      {obj.isArchived && (
        <div className="banner warn">
          {tx('此物件在垃圾桶中。')}
          <button className="btn small" onClick={() => void setArchived([obj.id], false)}>
            <Icon name="restore" size={14} /> {tx('還原')}
          </button>
          <button
            className="btn small danger"
            onClick={async () => {
              if (await appConfirm(tx('永久刪除後無法復原，確定嗎？'), { ok: tx('永久刪除'), danger: true })) {
                void deleteForever([obj.id]);
                navigate({ name: 'bin' }, true);
              }
            }}
          >
            {tx('永久刪除')}
          </button>
        </div>
      )}
      {obj.isTemplate && (
        <div className="banner">
          {tx('這是「')}{type?.name}{tx('」的範本。')}
          {obj.relations.__defaultTemplate ? (
            <span className="muted">{tx('（預設範本）')}</span>
          ) : (
            <button className="btn small" onClick={() => void setAsDefaultTemplate(obj.id)}>
              {tx('設為預設')}
            </button>
          )}
          <TemplateSync tpl={obj} />
        </div>
      )}
      {!isSet && <TemplateBar obj={obj} />}
      {obj.cover && (
        <Cover className="cover" cover={obj.cover}>
          <div className="cover-actions">
            <button className="btn small glass" onClick={coverPop.open}>
              {tx('更換封面')}
            </button>
            <button className="btn small glass" onClick={() => void updateObject(obj.id, { cover: '' })}>
              {tx('移除')}
            </button>
          </div>
        </Cover>
      )}
      <div className="page-inner">
        <div className="page-head">
          {layout !== 'note' && (
            <>
              {(obj.icon || layout === 'profile') && (
                <button className={`big-icon ${layout === 'profile' ? 'round' : ''}`} onClick={iconPop.open} aria-label={tx('變更圖示')}>
                  <ObjIcon obj={obj} type={type} size={layout === 'profile' ? 96 : 64} />
                </button>
              )}
              <div className="head-actions">
                {!obj.icon && layout !== 'profile' && layout !== 'todo' && (
                  <button className="btn ghost small" onClick={iconPop.open}>
                    <EmoText text={tx('😀 新增圖示')} />
                  </button>
                )}
                {!obj.cover && (
                  <button className="btn ghost small" onClick={coverPop.open}>
                    <EmoText text={tx('🖼 新增封面')} />
                  </button>
                )}
                {!showDescription && (
                  <button className="btn ghost small" onClick={() => void updateObject(obj.id, { featuredKeys: [...obj.featuredKeys, 'description'] })}>
                    <EmoText text={tx('✏️ 新增描述')} />
                  </button>
                )}
              </div>
              <div className="title-row">
                {layout === 'todo' && (
                  <button
                    className={`checkbox big ${isDone(obj) ? 'on' : ''}`}
                    role="checkbox"
                    aria-checked={!!isDone(obj)}
                    aria-label={tx('完成')}
                    onClick={() => void setRelationValue(obj.id, 'done', !isDone(obj))}
                  >
                    {isDone(obj) ? <Icon name="check" size={16} /> : null}
                  </button>
                )}
                <Title obj={obj} autoFocus={isNew && !isSet} placeholder={isSet ? tx('未命名的') + (type?.name ?? '') : tx('未命名')} />
              </div>
              {showDescription && <Description obj={obj} />}
            </>
          )}
          {layout === 'todo' && !obj.isTemplate && <TaskBar obj={obj} />}
          {featured.length > 0 && (
            <div className="featured">
              {featured.map((r) => LINK_LISTS.includes(r.key) ? <FoldedLinks key={r.key} obj={obj} rel={r} /> : (
                <div key={r.key} className="featured-item" title={r.name}>
                  <ValueEditor obj={obj} rel={r} placeholder={r.name} />
                </div>
              ))}
            </div>
          )}
        </div>

        {isSet ? <SetView obj={obj} /> : <BlockEditor obj={obj} autoFocus={layout === 'note' && isNew} />}

        {backlinks.length > 0 && !isSet && (
          <div className="backlinks">
            <div className="side-section-label">{tx('反向連結 ·')} {backlinks.length}</div>
            {backlinks.map((b) => (
              <button key={b.id} className="backlink" {...openProps(b.id)}>
                <ObjIcon obj={b} type={space.typeOf(b)} /> {displayName(b, space.typeOf(b)?.layout)}
                <span className="muted small">{relativeTime(b.updatedAt)}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {iconPop.anchor && (
        <Popover anchor={iconPop.anchor} onClose={iconPop.close} width={320}>
          <EmojiPicker
            onPick={(icon) => {
              void updateObject(obj.id, { icon });
              iconPop.close();
            }}
            onRemove={() => {
              void updateObject(obj.id, { icon: '' });
              iconPop.close();
            }}
          />
        </Popover>
      )}
      {coverPop.anchor && (
        <Popover anchor={coverPop.anchor} onClose={coverPop.close} width={320}>
          <CoverPicker
            onPick={(cover) => {
              void updateObject(obj.id, { cover });
              coverPop.close();
            }}
          />
        </Popover>
      )}
    </div>
  );
}

/** `onFile`: an uploaded picture goes there (to be cropped) instead of straight to `onPick`. */
export function CoverPicker({ onPick, onFile }: { onPick: (c: string) => void; onFile?: (f: File) => void }) {
  const [url, setUrl] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className="cover-picker">
      <div className="cover-grid">
        {Object.keys(COVERS).map((k) => (
          <button key={k} className="cover-swatch" style={coverStyle(k)} onClick={() => onPick(k)} aria-label={k} />
        ))}
      </div>
      <div className="row">
        <input className="input grow" placeholder={tx('圖片網址 https://…')} value={url} onChange={(e) => setUrl(e.target.value)} />
        <button className="btn small" disabled={!/^https?:\/\//.test(url)} onClick={() => onPick(url)}>
          {tx('使用')}
        </button>
      </div>
      <button className="btn ghost full" onClick={() => fileRef.current?.click()}>
        {tx('從裝置上傳圖片（離線儲存）')}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          if (onFile) onFile(f);
          else onPick(await downscaleImage(f, 1600));
        }}
      />
    </div>
  );
}

/** Store covers as compressed data URLs so they stay available offline. */
export async function downscaleImage(file: File, maxW: number): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const scale = Math.min(1, maxW / img.width);
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Plain-text contentEditable that saves on a short debounce. */
function PlainEditable({
  value,
  className,
  placeholder,
  onSave,
  onEnter,
  autoFocus,
  label,
}: {
  value: string;
  className: string;
  placeholder: string;
  onSave: (v: string) => void;
  onEnter?: () => void;
  autoFocus?: boolean;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<string | null>(null);
  const timer = useRef<number | null>(null);
  // Only a real, unsaved edit is ever written back (never on a plain unmount).
  const dirty = useRef(false);
  const saveRef = useRef(onSave);
  saveRef.current = onSave;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || value === last.current) return;
    if (dirty.current) return;
    el.textContent = value;
    last.current = value;
    el.classList.toggle('empty', !value);
  }, [value]);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);
  const flush = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!dirty.current) return;
    dirty.current = false;
    saveRef.current((last.current ?? '').replace(/\s+/g, ' ').trim());
  };
  // Also when the app is closed, loaded again or put in the background.
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
      flush();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div
      ref={ref}
      className={`${className} editable-plain`}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-label={label}
      data-placeholder={placeholder}
      onInput={() => {
        dirty.current = true;
        last.current = ref.current?.textContent ?? '';
        ref.current?.classList.toggle('empty', !last.current);
        if (timer.current) clearTimeout(timer.current);
        timer.current = window.setTimeout(flush, 400);
      }}
      onBlur={flush}
      onPaste={(e) => {
        e.preventDefault();
        document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s+/g, ' '));
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          flush();
          onEnter?.();
        }
      }}
    />
  );
}

function Title({ obj, autoFocus, placeholder }: { obj: EyesObject; autoFocus: boolean; placeholder: string }) {
  return (
    <PlainEditable
      value={obj.name}
      className="title-input"
      label={tx('標題')}
      placeholder={placeholder}
      autoFocus={autoFocus}
      onSave={(name) => void updateObject(obj.id, { name })}
      onEnter={() => {
        // The page's editor makes a new first line (below the title, above everything else).
        window.dispatchEvent(new CustomEvent('eyes:title-enter', { detail: obj.id }));
      }}
    />
  );
}

function Description({ obj }: { obj: EyesObject }) {
  return (
    <PlainEditable
      value={obj.description}
      className="description-input"
      label={tx('描述')}
      placeholder={tx('新增描述')}
      onSave={(description) => void updateObject(obj.id, { description })}
    />
  );
}

/** "More" menu for an object (header and sidebar share it). */
export function objectMenuItems(obj: EyesObject, ctx: ReturnType<typeof useSpace>, ui: ReturnType<typeof useUI.getState>): (MenuItem | 'sep')[] {
  const type = ctx.typeOf(obj);
  const items: (MenuItem | 'sep')[] = [
    { label: obj.isFavorite ? tx('取消最愛') : tx('加入最愛'), icon: 'star', onClick: () => void updateObject(obj.id, { isFavorite: !obj.isFavorite }) },
    {
      label: tx('釘選到首頁'),
      icon: 'pin',
      onClick: () => void pinToHome(obj.spaceId, { id: 'pin', type: type?.layout === 'set' || type?.layout === 'collection' ? 'set' : 'link', text: '', targetId: obj.id }).then(() => ui.showToast(tx('已釘選到首頁'))),
    },
    {
      label: tx('複製物件'),
      icon: 'copy',
      onClick: async () => {
        const c = await duplicateObject(obj.id);
        if (c) openObject(c.id);
      },
    },
    {
      label: tx('加入收藏集…'),
      icon: 'link',
      onClick: () => {
        const colType = `${ctx.space.id}:type:collection`;
        if (!ctx.all.some((o) => o.typeId === colType && !o.isArchived)) {
          ui.showToast(tx('還沒有收藏集，請先建立一個。'));
          return;
        }
        ui.pickObject(tx('加入哪個收藏集？'), (cid) => {
          const target = ctx.objects.get(cid);
          if (target?.items) {
            void addToCollection(cid, [obj.id]);
            ui.showToast(tx('已加入「{0}」', target.name || '未命名'));
          } else ui.showToast(tx('請選擇收藏集類型的物件'));
        });
      },
    },
    {
      label: tx('新增為側欄小工具'),
      icon: 'widget',
      onClick: () => {
        void addWidget(ctx.space.id, 'object', obj.id);
        ui.showToast(tx('已加到側欄'));
      },
    },
    { label: tx('字數…'), icon: 'words', onClick: () => openWordCount(obj.id) },
    ...(obj.isTemplate ? [] : [{ label: tx('變色文字…'), icon: '🎨', onClick: () => openWordColors(obj.items || obj.setOf ? { set: obj.id } : { page: obj.id }) }]),
    { label: tx('版本記錄…'), icon: 'restore', onClick: () => openVersionHistory(obj.id) },
    {
      label: tx('匯出 Markdown'),
      icon: 'export',
      onClick: async () => {
        const title = displayName(obj, type?.layout);
        try {
          const ids = allBlocks(obj.blocks).flatMap((b) => (b.fileId ? [b.fileId] : []));
          const files = new Map((await db.files.bulkGet(ids)).flatMap((f) => (f ? [[f.id, f.name] as const] : [])));
          const md = `# ${title}\n\n${blocksToMarkdown(obj.blocks, (id) => ctx.objects.get(id)?.name || tx('未命名'), (id) => files.get(id))}\n`;
          if (await saveTextFile(`${safeFileName(title)}.md`, md, 'md')) ui.showToast(tx('已匯出'));
        } catch (e) {
          void appAlert(tx('匯出失敗：{0}', e instanceof Error ? e.message : String(e)));
        }
      },
    },
  ];
  if (!obj.isTemplate && type && type.layout !== 'set' && type.layout !== 'collection') {
    items.push({
      label: tx('從純純寫作匯入…'),
      icon: 'restore',
      onClick: () => void importPureWriterInto(obj, ui.showToast),
    });
    items.push({
      label: tx('另存為範本'),
      icon: 'template',
      onClick: async () => {
        const tpl = await createObject(ctx.space.id, obj.typeId, {
          name: tx('{0} 範本', obj.name || type.name),
          icon: obj.icon,
          cover: obj.cover,
          blocks: withoutMarks(obj.blocks),
          relations: { ...obj.relations },
          isTemplate: true,
        });
        ui.showToast(tx('已建立範本'));
        openObject(tpl.id);
      },
    });
  }
  items.push('sep', {
    label: obj.isArchived ? tx('從垃圾桶還原') : tx('移到垃圾桶'),
    icon: obj.isArchived ? 'restore' : 'bin',
    danger: !obj.isArchived,
    onClick: () => {
      void setArchived([obj.id], !obj.isArchived);
      if (!obj.isArchived) {
        ui.showToast(tx('已移到垃圾桶'));
        pageBack();
      }
    },
  });
  return items;
}

export function ObjectMenuButton({ obj }: { obj: EyesObject }) {
  const ctx = useSpace();
  const pop = usePopover();
  return (
    <>
      <button className="icon-btn" aria-label={tx('更多')} title={tx('更多')} onClick={pop.open}>
        <Icon name="more" />
      </button>
      {pop.anchor && (
        <Popover anchor={pop.anchor} onClose={pop.close} width={230}>
          <MenuList items={objectMenuItems(obj, ctx, useUI.getState())} onClose={pop.close} />
        </Popover>
      )}
    </>
  );
}

/** On a template: whether its changes reach the objects made from it, and linking other objects of the type to it. */
function TemplateSync({ tpl }: { tpl: EyesObject }) {
  const ctx = useSpace();
  const linked = ctx.all.filter((o) => o.templateId === tpl.id && !o.isTemplate);
  const loose = ctx.all.filter((o) => o.typeId === tpl.typeId && !o.isTemplate && !o.templateId && !o.isArchived);
  const on = tpl.syncTemplate !== false;
  return (
    <div className="tpl-sync">
      <label className="check-line">
        <input type="checkbox" checked={on} onChange={(e) => void updateObject(tpl.id, { syncTemplate: e.target.checked })} />
        {tx('同步修改到使用此範本的')} {linked.length} {tx('個物件')}
      </label>
      <span className="muted small">{tx('物件裡已改動過的內容不會被覆蓋。')}</span>
      {loose.length > 0 && (
        <button
          className="btn small"
          onClick={async () => {
            const yes = await appConfirm(tx('把 {0} 個沒有範本的「{1}」物件連到這個範本？之後範本的修改也會同步給它們（和範本內容相同的區塊才會跟著改）。', loose.length, ctx.typeOf(tpl)?.name ?? ''), { ok: tx('連結') });
            if (!yes) return;
            for (const o of loose) await updateObject(o.id, { templateId: tpl.id });
          }}
        >
          {tx('連結其他同類型物件（')}{loose.length}{tx('）')}
        </button>
      )}
    </div>
  );
}

/** Previous / next object of the set or collection view this page was opened from. */
function BrowseBar({ id }: { id: string }) {
  const { ids, title } = useBrowse();
  const space = useSpace();
  const [listOpen, setListOpen] = useState(false);
  const i = ids.indexOf(id);
  if (i < 0 || ids.length < 2) return null;
  const prev = i > 0 ? space.objects.get(ids[i - 1]) : undefined;
  const next = i < ids.length - 1 ? space.objects.get(ids[i + 1]) : undefined;
  const name = (o?: EyesObject) => (o ? o.name || tx('未命名') : '');
  return (
    <nav className="browse-bar" aria-label={tx('同一集合的物件')}>
      <button className="browse-btn" disabled={!prev} aria-label={tx('上一個物件')} title={name(prev)} onClick={() => prev && navigate({ name: 'object', id: prev.id })}>
        <Icon name="back" size={18} />
        <span className="ellipsis">{name(prev)}</span>
      </button>
      <button
        className="browse-pos"
        aria-expanded={listOpen}
        aria-label={tx('「{0}」的條目', title || tx('未命名'))}
        title={tx('「{0}」的條目', title || tx('未命名'))}
        onClick={() => {
          (document.activeElement as HTMLElement | null)?.blur(); // the keyboard goes away
          setListOpen(true);
        }}
      >
        <span className="ellipsis">{title || tx('未命名')}</span>
        <span className="muted">
          {i + 1}/{ids.length}
        </span>
      </button>
      <button className="browse-btn next" disabled={!next} aria-label={tx('下一個物件')} title={name(next)} onClick={() => next && navigate({ name: 'object', id: next.id })}>
        <span className="ellipsis">{name(next)}</span>
        <Icon name="forward" size={18} />
      </button>
      {listOpen && <BrowsePanel id={id} onClose={() => setListOpen(false)} />}
    </nav>
  );
}

/** The page's scroller; on phones a swipe goes to the previous / next object (see swipeNav). */
function SwipePage({ id, children }: { id: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const { ids } = useBrowse();
  const i = ids.indexOf(id);
  useSwipeNav(ref, i > 0 ? ids[i - 1] : undefined, i >= 0 && i < ids.length - 1 ? ids[i + 1] : undefined);
  const [enter] = useState(takeSwipeEntry);
  return (
    <div className="page-scroll" ref={ref}>
      <div className={enter ? `swipe-in ${enter}` : undefined}>{children}</div>
    </div>
  );
}

/** 純純寫作 backup (.pwb) → books, volumes and documents as pages under `obj`. */
async function importPureWriterInto(obj: EyesObject, toast: (t: string) => void): Promise<void> {
  const [file] = await openBinaryFiles('any');
  if (!file) return;
  try {
    toast(tx('正在讀取純純寫作備份…'));
    const { readPureWriter, countOf } = await import('../lib/pureWriter');
    const books = await readPureWriter(new Uint8Array(file.data));
    const n = countOf(books);
    if (!n.books) {
      void appAlert(tx('這個備份裡沒有書。'));
      return;
    }
    const ok = await appConfirm(
      tx('把 {0} 本書、{1} 卷、{2} 篇文件匯入到「{3}」底下？每本書、每卷、每篇文件各是一個頁面；再匯入一次會更新同一批頁面，不會重複。', n.books, n.volumes, n.docs, obj.name || '未命名'),
      { ok: tx('匯入') },
    );
    if (!ok) return;
    let shown = -1;
    const r = await importPureWriterBooks(obj.id, books, (done, total) => {
      const pct = Math.floor((done / total) * 10) * 10;
      if (pct !== shown && pct < 100) toast(tx('正在匯入… {0}%', pct));
      shown = pct;
    });
    toast(tx('匯入完成：新增 {0}、更新 {1}、未變 {2}', r.added, r.updated, r.kept));
  } catch (e) {
    void appAlert(tx('匯入失敗：{0}', e instanceof Error ? e.message : String(e)));
  }
}
