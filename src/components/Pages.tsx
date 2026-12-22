import { useEffect, useRef, useState } from 'react';
import { addFile, deleteForever, deleteSpace, ensureHome, moveEditTodosIntoHome, setArchived, setGreeting, setGreetingCover, updateObject, updateSpace } from '../db/repo';
import { CoverPicker, downscaleImage } from './ObjectPage';
import { ImageCropper } from './ImageCropper';
import type { Block, EyesObject, Space } from '../db/schema';
import { newId } from '../lib/id';
import { htmlToText } from '../lib/sanitize';
import { SLASH_ITEMS } from './editor/blockTypes';
import { BlockEditor } from './editor/BlockEditor';
import { exportBackup, importBackup, parseBackup } from '../db/backup';
import { db, getMeta, requestPersistence } from '../db/db';
import { openBinaryFiles, openTextFile, saveTextFile, isTauri } from '../lib/platform';
import { useSpace } from '../state/space';
import { navigate, openObject } from '../state/router';
import { useUI, type FontChoice, type Theme } from '../state/ui';
import { AnytypeImportCard } from './AnytypeImport';
import { SyncCard } from './SyncCard';
import { ToolbarSettings } from './ToolbarSettings';
import { clearCustomFont, setCustomFont } from '../lib/customFont';
import { Cover, Emo, EmoText, EmojiPicker, Icon, MenuList, ObjIcon, Popover, SpaceAvatar, formatDate, relativeTime, usePopover } from './common';
import { fileRef } from './useFile';
import { TopBar } from './TopBar';
import { displayName } from './sets/SetView';
import { appAlert, appConfirm } from './dialogs';
import { createWithTemplate } from './newObject';
import { dataUrlBytes } from '../lib/files';

// ---------------------------------------------------------------- home

/** The four times of day for the home page's greeting, and what each says unless changed. */
export const GREETING_SLOTS = [
  { label: '深夜', hours: '0–5 點', text: '夜深了' },
  { label: '早上', hours: '5–12 點', text: '早安' },
  { label: '下午', hours: '12–18 點', text: '午安' },
  { label: '晚上', hours: '18–24 點', text: '晚安' },
];

/** The home cover's shape (width : height), the same on every screen, so a cropped picture fits it exactly. */
export const HOME_COVER_ASPECT = 3;

/** Which of the four times of day an hour is in (深夜, 早上, 下午, 晚上). */
export const greetingSlot = (hour: number) => (hour < 5 ? 0 : hour < 12 ? 1 : hour < 18 ? 2 : 3);

export function greetingFor(space: Space, hour: number): string {
  const i = greetingSlot(hour);
  return space.greetings?.[i]?.trim() || GREETING_SLOTS[i].text;
}

/** 問候語: the greeting for each time of day, in 空間設定. */
function GreetingSettings({ space }: { space: Space }) {
  const save = (i: number, v: string) => void setGreeting(space.id, i, v);
  // A cover for one time of day: picked, cropped to the cover's shape, stored offline.
  const fileRef_ = useRef<HTMLInputElement>(null);
  const [coverFor, setCoverFor] = useState<number | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const pickCover = (i: number) => {
    setCoverFor(i);
    fileRef_.current?.click();
  };
  return (
    <div className="greeting-settings">
      <h3>首頁問候語與封面</h3>
      <input
        ref={fileRef_}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) setCropFile(f);
        }}
      />
      {cropFile && coverFor !== null && (
        <ImageCropper
          file={cropFile}
          aspect={HOME_COVER_ASPECT}
          title={`${GREETING_SLOTS[coverFor].label}的首頁封面`}
          onClose={() => setCropFile(null)}
          onDone={async (dataUrl) => {
            const slot = coverFor;
            setCropFile(null);
            const data = dataUrlBytes(dataUrl);
            const id = await addFile(space.id, `首頁封面-${GREETING_SLOTS[slot].label}.jpg`, 'image/jpeg', data);
            await setGreetingCover(space.id, slot, `file:${id}`);
          }}
        />
      )}
      {GREETING_SLOTS.map((s, i) => (
        <label key={`${space.id}${i}`} className="greeting-row">
          <span className="greeting-label">
            {s.label}
            <span className="muted small"> {s.hours}</span>
          </span>
          <input
            className="input grow"
            aria-label={`${s.label}問候語`}
            placeholder={s.text}
            defaultValue={space.greetings?.[i] ?? ''}
            key={`${space.greetings?.[i] ?? ''}`}
            onBlur={(e) => save(i, e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
          <span className="greeting-cover">
            {space.greetingCovers?.[i] ? (
              <>
                <button className="greeting-cover-thumb" aria-label={`更換${s.label}的封面`} title="更換封面" onClick={(e) => (e.preventDefault(), pickCover(i))}>
                  <Cover className="greeting-cover-img" cover={space.greetingCovers[i]} />
                </button>
                <button
                  className="icon-btn tiny"
                  aria-label={`移除${s.label}的封面`}
                  title="移除封面"
                  onClick={(e) => {
                    e.preventDefault();
                    void setGreetingCover(space.id, i, '');
                  }}
                >
                  <Icon name="close" size={12} />
                </button>
              </>
            ) : (
              <button className="btn small ghost" aria-label={`${s.label}的封面`} onClick={(e) => (e.preventDefault(), pickCover(i))}>
                ＋ 封面
              </button>
            )}
          </span>
        </label>
      ))}
      <p className="muted small">留空就用預設的問候語。各時段可以有自己的首頁封面（沒有設定的時段用首頁本身的封面）。</p>
    </div>
  );
}

export function Home() {
  const space = useSpace();
  const openSearch = useUI((s) => s.openSearch);
  const quick = space.typeList.filter((t) => t.layout !== 'collection' && t.layout !== 'set').slice(0, 6);
  // The time of day can change while the page is open (greeting and cover follow it).
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    const t = window.setInterval(() => setHour(new Date().getHours()), 60_000);
    return () => clearInterval(t);
  }, []);
  const greet = greetingFor(space.space, hour);
  const home = space.home;
  // 設定 › 首頁問候語 can give each time of day its own cover; else the home page's own.
  const slotCover = space.space.greetingCovers?.[greetingSlot(hour)] || '';
  const cover = slotCover || home?.cover || '';
  const [editing, setEditing] = useState(false);
  const coverPop = usePopover();
  const avatarPop = usePopover();
  /** A picture uploaded for the cover, being cropped. */
  const [cropFile, setCropFile] = useState<File | null>(null);
  useEffect(() => {
    if (!home) void ensureHome(space.space.id);
    else if (!home.relations.__editTodosBlock) void moveEditTodosIntoHome(home.id);
  }, [home, space.space.id]);
  const hidden = new Set(homeHidden(home));

  return (
    <div className="main">
      <TopBar title="首頁" />
      <div className="page-scroll">
        {cover && (
          <Cover className="cover home-cover" cover={cover}>
            {editing && slotCover && <span className="cover-slot-note">此時段的封面（在設定中更改）</span>}
            {editing && !slotCover && (
              <div className="cover-actions home-cover-actions">
                <button className="btn small glass" onClick={coverPop.open}>
                  更換封面
                </button>
                <button className="btn small glass" onClick={() => home && void updateObject(home.id, { cover: "" })}>
                  移除
                </button>
              </div>
            )}
          </Cover>
        )}
        <div className={`home ${editing ? 'home-editing' : ''} ${cover ? 'has-cover' : ''}`}>
          {home?.icon && (
            <button className="home-avatar" aria-label="首頁頭像" onClick={(e) => editing && avatarPop.open(e)} disabled={!editing}>
              <ObjIcon obj={home} size={72} />
            </button>
          )}
          {editing && home && (
            <div className="row gap wrap home-look">
              <button className="btn ghost small" onClick={coverPop.open}>
                🖼 {home.cover ? '更換封面' : '新增封面'}
              </button>
              <button className="btn ghost small" onClick={avatarPop.open}>
                😀 {home.icon ? '更換頭像' : '新增頭像'}
              </button>
            </div>
          )}
          <div className="home-head">
            <h1 className="home-greet">
              {greet}
              {/[，。！？!?,.~～…]$/.test(greet) ? ' ' : '，'}
              <span className="muted home-space">
                <SpaceAvatar icon={space.space.icon} size={30} /> {space.space.name}
              </span>
            </h1>
            <button className={`btn small ${editing ? 'primary' : 'ghost'}`} aria-pressed={editing} onClick={() => setEditing(!editing)}>
              {editing ? (
                <>
                  <Icon name="check" size={14} /> 完成
                </>
              ) : (
                <>
                  <Icon name="settings" size={14} /> 編輯首頁
                </>
              )}
            </button>
          </div>
          <button className="home-search" onClick={openSearch}>
            <Icon name="search" /> 搜尋或建立物件… <span className="kbd hide-mobile">Ctrl K</span>
          </button>
          {editing && home ? (
            <HomeEditor home={home} />
          ) : (
            <>
              {!hidden.has('quick') && (
                <div className="quick-create">
                  {quick.map((t) => (
                    <button
                      key={t.id}
                      className="quick-btn"
                      onClick={async () => {
                        const o = await createWithTemplate(space.space.id, t.id);
                        if (o) openObject(o.id);
                      }}
                    >
                      <span className="quick-icon"><Emo e={t.icon} /></span>
                      <span>{t.name}</span>
                    </button>
                  ))}
                </div>
              )}
              {/* The rest of the home page is edited like any page: blocks pinned from pages, recent edits, notes… */}
              <div className="home-body">{home && <BlockEditor key={home.id} obj={home} />}</div>
            </>
          )}
        </div>
      </div>
      {coverPop.anchor && home && (
        <Popover anchor={coverPop.anchor} onClose={coverPop.close} width={320}>
          <CoverPicker
            onPick={(cover) => {
              void updateObject(home.id, { cover });
              coverPop.close();
            }}
            onFile={(f) => {
              coverPop.close();
              setCropFile(f);
            }}
          />
        </Popover>
      )}
      {cropFile && home && (
        <ImageCropper
          file={cropFile}
          aspect={HOME_COVER_ASPECT}
          onClose={() => setCropFile(null)}
          onDone={(cover) => {
            void updateObject(home.id, { cover });
            setCropFile(null);
          }}
        />
      )}
      {avatarPop.anchor && home && (
        <Popover anchor={avatarPop.anchor} onClose={avatarPop.close} width={320}>
          <AvatarUpload
            onPick={(icon) => {
              void updateObject(home.id, { icon });
              avatarPop.close();
            }}
          />
          <EmojiPicker
            onPick={(icon) => {
              void updateObject(home.id, { icon });
              avatarPop.close();
            }}
            onRemove={
              home.icon
                ? () => {
                    void updateObject(home.id, { icon: '' });
                    avatarPop.close();
                  }
                : undefined
            }
          />
        </Popover>
      )}
    </div>
  );
}

/** A photo as the home page's avatar: made square and small, stored offline. */
function AvatarUpload({ onPick }: { onPick: (icon: string) => void }) {
  const space = useSpace();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="avatar-upload">
      <button className="btn ghost full" onClick={() => ref.current?.click()}>
        📷 上傳圖片作為頭像
      </button>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const url = await downscaleImage(f, 320);
          const data = dataUrlBytes(url);
          const id = await addFile(space.space.id, f.name, 'image/jpeg', data);
          onPick(`file:${id}`);
        }}
      />
    </div>
  );
}

/** Parts of the home page that are hidden (快速建立). */
const homeHidden = (home?: EyesObject): string[] => (Array.isArray(home?.relations.__homeHidden) ? (home!.relations.__homeHidden as string[]) : []);

const HOME_FIXED: Record<string, { label: string; icon: string }> = {
  quick: { label: '快速建立', icon: '⚡' },
};

/** Changes to the home page's blocks from 編輯首頁, in order. */
let homeQueue: Promise<void> = Promise.resolve();

/** 編輯首頁: the home page's widgets as a list to reorder, remove and add to. */
function HomeEditor({ home }: { home: EyesObject }) {
  const space = useSpace();
  const pickObject = useUI((s) => s.pickObject);
  const addPop = usePopover();
  const hidden = homeHidden(home);
  const setHidden = (list: string[]) => void updateObject(home.id, { relations: { ...home.relations, __homeHidden: list } });
  const blocks = home.blocks;
  // Each change is made to the blocks as saved, one after another: two quick changes
  // (方塊 on two cards, say) must not undo each other.
  const changeBlocks = (fn: (list: Block[]) => Block[]) => {
    homeQueue = homeQueue.then(async () => {
      const cur = await db.objects.get(home.id);
      if (cur) await updateObject(home.id, { blocks: fn(cur.blocks) });
    });
  };
  // Drag ⠿ (finger or mouse) to reorder: the card under the pointer is where it goes.
  const listRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; over: number } | null>(null);
  const startDrag = (id: string, e: React.PointerEvent<HTMLElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    // Where it goes among the other cards: how many of them are above the pointer.
    const indexAt = (y: number) =>
      [...(listRef.current?.querySelectorAll<HTMLElement>('.home-widget-card.movable:not(.dragging)') ?? [])].filter((r) => {
        const rect = r.getBoundingClientRect();
        return y > rect.top + rect.height / 2;
      }).length;
    const from = blocks.findIndex((b) => b.id === id);
    setDrag({ id, over: from });
    const onMove = (ev: PointerEvent) => setDrag({ id, over: indexAt(ev.clientY) });
    const onUp = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      const to = indexAt(ev.clientY);
      if (to !== from && from >= 0) {
        changeBlocks((cur) => {
          const moving = cur.find((b) => b.id === id);
          if (!moving) return cur;
          const list = cur.filter((b) => b.id !== id);
          list.splice(to, 0, moving);
          return list;
        });
      }
      setDrag(null);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  };
  const add = (b: Block) => changeBlocks((cur) => [...cur, b]);
  const label = (b: Block): { icon: string; text: string } => {
    if (b.type === 'favorites') return { icon: '⭐', text: '我的最愛' };
    if (b.type === 'recent') return { icon: '🕘', text: '最近編輯' };
    if (b.type === 'activity') return { icon: '🗓️', text: '編輯紀錄' };
    if (b.type === 'editTodos') return { icon: '🔖', text: '繼續編輯...' };
    if (b.type === 'set' || b.type === 'link') {
      const o = b.targetId ? space.objects.get(b.targetId) : undefined;
      return { icon: b.type === 'set' ? '▦' : '↗', text: o ? o.name || '未命名' : '已刪除的物件' };
    }
    const item = SLASH_ITEMS.find((x) => x.type === b.type);
    const t = htmlToText(b.text).trim();
    return { icon: item?.icon ?? '▫️', text: t ? t.slice(0, 40) : (item?.label ?? b.type) };
  };

  return (
    <div className="home-editor">
      <p className="muted small">調整首頁顯示的小工具：拖曳 ⠿ 排序，✕ 移除。按「完成」回到首頁。</p>
      {Object.entries(HOME_FIXED)
        .filter(([k]) => !hidden.includes(k))
        .map(([k, f]) => (
          <div key={k} className="home-widget-card">
            <span className="home-widget-icon"><Emo e={f.icon} /></span>
            <span className="grow">{f.label}</span>
            <span className="muted small">固定在上方</span>
            <button className="icon-btn tiny" aria-label={`移除 ${f.label}`} onClick={() => setHidden([...hidden, k])}>
              <Icon name="close" size={13} />
            </button>
          </div>
        ))}
      <div ref={listRef} role="list" aria-label="首頁小工具">
      {blocks.map((b) => {
        const l = label(b);
        // The line shows where it would go (among the other cards).
        const others = drag ? blocks.filter((x) => x.id !== drag.id) : [];
        const oi = others.findIndex((x) => x.id === b.id);
        const dropCls = !drag || oi < 0 ? '' : drag.over === oi ? ' drop-before' : drag.over === others.length && oi === others.length - 1 ? ' drop-after' : '';
        return (
          <div key={b.id} role="listitem" className={`home-widget-card movable${drag?.id === b.id ? ' dragging' : ''}${dropCls}`}>
            <span className="tool-grip" aria-label={`拖曳 ${l.text}`} title="拖曳排序" onPointerDown={(e) => startDrag(b.id, e)}>
              ⠿
            </span>
            <span className="home-widget-icon"><Emo e={l.icon} /></span>
            <span className="grow ellipsis">{l.text}</span>
            {(b.type === 'link' || b.type === 'set') && (
              <div className="seg small home-tile-seg" role="group" aria-label={`${l.text} 的顯示方式`}>
                <button className={!b.tile ? 'on' : ''} aria-pressed={!b.tile} onClick={() => changeBlocks((cur) => cur.map((x) => (x.id === b.id ? { ...x, tile: undefined } : x)))}>
                  {b.type === 'set' ? '集合' : '一行'}
                </button>
                <button className={b.tile ? 'on' : ''} aria-pressed={!!b.tile} onClick={() => changeBlocks((cur) => cur.map((x) => (x.id === b.id ? { ...x, tile: true } : x)))}>
                  方塊
                </button>
              </div>
            )}
            <button className="icon-btn tiny" aria-label={`移除 ${l.text}`} onClick={() => changeBlocks((cur) => cur.filter((x) => x.id !== b.id))}>
              <Icon name="close" size={13} />
            </button>
          </div>
        );
      })}
      </div>
      {blocks.length === 0 && hidden.length === Object.keys(HOME_FIXED).length && <div className="menu-empty">首頁是空的</div>}
      <button className="btn ghost full home-widget-add" onClick={addPop.open}>
        <Icon name="plus" /> 新增小工具
      </button>
      {addPop.anchor && (
        <Popover anchor={addPop.anchor} onClose={addPop.close} width={250}>
          <MenuList
            onClose={addPop.close}
            items={[
              ...Object.entries(HOME_FIXED)
                .filter(([k]) => hidden.includes(k))
                .map(([k, f]) => ({ label: f.label, icon: f.icon, onClick: () => setHidden(hidden.filter((x) => x !== k)) })),
              ...(blocks.some((b) => b.type === 'editTodos') ? [] : [{ label: '繼續編輯...', icon: '🔖', onClick: () => add({ id: newId('b'), type: 'editTodos', text: '' }) }]),
              { label: '我的最愛', icon: '⭐', onClick: () => add({ id: newId('b'), type: 'favorites', text: '', limit: 8 }) },
              { label: '最近編輯', icon: '🕘', onClick: () => add({ id: newId('b'), type: 'recent', text: '', limit: 8 }) },
              { label: '編輯紀錄', icon: '🗓️', onClick: () => add({ id: newId('b'), type: 'activity', text: '' }) },
              {
                label: '內嵌集合…',
                icon: '▦',
                onClick: () => pickObject('選擇集合查詢或收藏集', (id) => add({ id: newId('b'), type: 'set', text: '', targetId: id })),
              },
              { label: '連結物件…', icon: '↗', onClick: () => pickObject('連結到物件', (id) => add({ id: newId('b'), type: 'link', text: '', targetId: id })) },
              { label: '文字', icon: 'Aa', onClick: () => add({ id: newId('b'), type: 'text', text: '' }) },
              { label: '標題', icon: 'H2', onClick: () => add({ id: newId('b'), type: 'h2', text: '標題' }) },
              { label: '分隔線', icon: '—', onClick: () => add({ id: newId('b'), type: 'divider', text: '' }) },
            ]}
          />
        </Popover>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- bin

export function Bin() {
  const space = useSpace();
  const archived = space.all.filter((o) => o.isArchived).sort((a, b) => b.updatedAt - a.updatedAt);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const toggle = (id: string) => {
    const n = new Set(sel);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setSel(n);
  };
  const ids = sel.size ? [...sel] : archived.map((o) => o.id);
  return (
    <div className="main">
      <TopBar title="垃圾桶" />
      <div className="page-scroll">
        <div className="page-inner narrow">
          <h1 className="page-title">🗑 垃圾桶</h1>
          <p className="muted">移到垃圾桶的物件仍保留在裝置上，可以還原；永久刪除後只會留下同步用的刪除記錄。</p>
          {archived.length > 0 && (
            <div className="row gap">
              <button
                className="btn"
                onClick={() => {
                  void setArchived(ids, false);
                  setSel(new Set());
                }}
              >
                <Icon name="restore" /> {sel.size ? `還原 ${sel.size} 個` : '全部還原'}
              </button>
              <button
                className="btn danger"
                onClick={async () => {
                  if (!(await appConfirm(`永久刪除 ${ids.length} 個物件？此操作無法復原。`, { ok: '永久刪除', danger: true }))) return;
                  void deleteForever(ids);
                  setSel(new Set());
                }}
              >
                <Icon name="bin" /> {sel.size ? `永久刪除 ${sel.size} 個` : '清空垃圾桶'}
              </button>
            </div>
          )}
          <div className="home-list">
            {archived.map((o) => {
              const type = space.typeOf(o);
              return (
                <div key={o.id} className="home-row">
                  <input type="checkbox" checked={sel.has(o.id)} onChange={() => toggle(o.id)} aria-label="選取" />
                  <button className="row-link grow" onClick={() => openObject(o.id)}>
                    <ObjIcon obj={o} type={type} /> <span className="ellipsis">{displayName(o, type?.layout)}</span>
                  </button>
                  <span className="muted small">{relativeTime(o.updatedAt)}</span>
                </div>
              );
            })}
            {archived.length === 0 && <div className="menu-empty">垃圾桶是空的</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- settings

/** 英文字體: a font file for English text, kept on this device. */
function CustomFontRow() {
  const showToast = useUI((s) => s.showToast);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void getMeta<{ name: string } | null>('customFont', null).then((f) => setName(f?.name ?? null));
  }, []);
  const pick = async () => {
    setBusy(true);
    try {
      const [file] = await openBinaryFiles('any');
      if (!file) return;
      setName(await setCustomFont(file.name, file.data));
      showToast('已套用英文字體');
    } catch (e) {
      void appAlert(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <h3 className="settings-sub">英文字體</h3>
      <div className="row gap wrap">
        {name ? (
          <>
            <span className="chip on" title={name}>
              {name}
            </span>
            <button className="btn small" disabled={busy} onClick={() => void pick()}>
              更換…
            </button>
            <button
              className="btn small"
              disabled={busy}
              onClick={() =>
                void clearCustomFont().then(() => {
                  setName(null);
                  showToast('已改回預設英文字體');
                })
              }
            >
              移除
            </button>
          </>
        ) : (
          <button className="btn small" disabled={busy} onClick={() => void pick()}>
            選擇字型檔…
          </button>
        )}
      </div>
      <p className="muted small">
        英文使用你選的字型檔（.ttf／.otf／.woff2），中文仍依上面的字體設定。Android 的 App 內頁無法讀取手機佈景主題換的系統字體，可以改在這裡選擇同一個字型檔。字型只存在這台裝置。
      </p>
    </>
  );
}

export function Settings() {
  const space = useSpace();
  const { theme, setTheme, font, setFont, smartFill, setSmartFill, motion, setMotion, headingPanels, setHeadingPanels, headingMark, setHeadingMark, emojiStyle, setEmojiStyle, showToast, setSpace } = useUI();
  const iconPop = usePopover();
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [usage, setUsage] = useState<string>('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted);
    void navigator.storage?.estimate?.().then((e) => {
      if (e.usage != null) setUsage(`${(e.usage / 1024 / 1024).toFixed(1)} MB`);
    });
  }, []);

  const doExport = async (all: boolean, withFiles = true) => {
    const stamp = formatDate(Date.now()).replace(/\//g, '-');
    try {
      showToast('正在準備備份…');
      const data = await exportBackup(all ? undefined : space.space.id, withFiles);
      let shown = -1;
      const ok = await saveTextFile(`EYES-${all ? '全部' : space.space.name}${withFiles ? '' : '-不含圖片'}-${stamp}.json`, JSON.stringify(data), 'json', (done) => {
        const pct = Math.floor(done * 10) * 10;
        if (pct !== shown && pct < 100) showToast(`正在匯出備份… ${pct}%`);
        shown = pct;
      });
      if (ok) showToast('備份已匯出');
    } catch (e) {
      void appAlert(`匯出失敗：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const doImport = async () => {
    setBusy(true);
    try {
      const text = await openTextFile('json');
      if (!text) return;
      const stats = await importBackup(parseBackup(text));
      showToast(`合併完成：新增 ${stats.added}、更新 ${stats.updated}、略過 ${stats.skipped}`);
    } catch (e) {
      void appAlert(`匯入失敗：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="main">
      <TopBar title="設定" />
      <div className="page-scroll">
        <div className="page-inner narrow settings">
          <h1 className="page-title">設定</h1>

          <section className="settings-card">
            <h2>空間</h2>
            <div className="row gap">
              <button className="space-avatar-btn" onClick={iconPop.open} aria-label="空間頭像" title="空間頭像（選填）">
                <SpaceAvatar icon={space.space.icon} size={48} placeholder={<Icon name="plus" size={18} />} />
              </button>
              <input
                className="input grow"
                defaultValue={space.space.name}
                key={space.space.id}
                aria-label="空間名稱"
                onBlur={(e) => e.target.value.trim() && void updateSpace(space.space.id, { name: e.target.value.trim() })}
              />
            </div>
            <p className="muted small">建立於 {formatDate(space.space.createdAt)} · {space.all.length} 個物件</p>
            <GreetingSettings space={space.space} />
            {space.spaces.length > 1 && (
              <button
                className="btn danger small"
                onClick={async () => {
                  if (!(await appConfirm(`刪除空間「${space.space.name}」與其中所有物件？`, { ok: '刪除空間', danger: true }))) return;
                  const other = space.spaces.find((s) => s.id !== space.space.id)!;
                  void deleteSpace(space.space.id).then(() => {
                    setSpace(other.id);
                    navigate({ name: 'home' }, true);
                  });
                }}
              >
                刪除此空間
              </button>
            )}
          </section>

          <section className="settings-card">
            <h2>外觀</h2>
            <div className="seg">
              {(
                [
                  ['light', '淺色'],
                  ['dark', '深色'],
                  ['system', '跟隨系統'],
                ] as [Theme, string][]
              ).map(([k, label]) => (
                <button key={k} className={theme === k ? 'on' : ''} onClick={() => setTheme(k)}>
                  {label}
                </button>
              ))}
            </div>
            <h3 className="settings-sub">字體</h3>
            <div className="seg" role="group" aria-label="字體">
              {(
                [
                  ['wenkai', '霞鶩文楷'],
                  ['system', '跟隨系統'],
                ] as [FontChoice, string][]
              ).map(([k, label]) => (
                <button key={k} className={font === k ? 'on' : ''} aria-pressed={font === k} onClick={() => setFont(k)}>
                  {label}
                </button>
              ))}
            </div>
            <CustomFontRow />
            <h3 className="settings-sub">表情符號</h3>
            <div className="row gap wrap emoji-style-row">
              <div className="seg" role="group" aria-label="表情符號樣式">
                {(
                  [
                    ['pixel', '像素'],
                    ['standard', '標準'],
                  ] as const
                ).map(([k, label]) => (
                  <button key={k} className={emojiStyle === k ? 'on' : ''} aria-pressed={emojiStyle === k} onClick={() => setEmojiStyle(k)}>
                    {label}
                  </button>
                ))}
              </div>
              <span className="emoji-style-preview" aria-hidden="true">
                <EmoText text="😀🐱🍎⭐👶🎮" />
              </span>
            </div>
            <p className="muted small">像素：圖示、選單與表情符號選擇器用像素風格的表情（像素包裡沒有的仍用標準樣式）。內文裡打的表情符號維持標準樣式。</p>
            <h3 className="settings-sub">頁面</h3>
            <label className="check-line">
              <input type="checkbox" checked={headingPanels} onChange={(e) => setHeadingPanels(e.target.checked)} /> 標題背景板
            </label>
            <p className="muted small">標題 1 與其下方的內容（直到下一個標題 1）組成一張卡片；標題 2、標題 3 在標題旁加上標示線。</p>
            <div className="row gap wrap heading-mark-row">
              <span>標題文字底色</span>
              <div className="seg small" role="group" aria-label="標題文字底色">
                {(
                  [
                    ['marker', '螢光筆'],
                    ['band', '底色'],
                    ['off', '關閉'],
                  ] as const
                ).map(([k, label]) => (
                  <button key={k} className={headingMark === k ? 'on' : ''} aria-pressed={headingMark === k} onClick={() => setHeadingMark(k)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <p className="muted small">標題 1 的文字後方加上一道顏色（跟著文字顏色），只在文字底下，換行也跟著。</p>

            <h3 className="settings-sub">動畫</h3>
            <label className="check-line">
              <input type="checkbox" checked={motion} onChange={(e) => setMotion(e.target.checked)} /> 介面動畫
            </label>
            <p className="muted small">頁面切換、對話框、按鈕與新區塊的動畫。系統設定為「減少動態效果」時會自動關閉。</p>
          </section>

          <section className="settings-card">
            <h2>編輯</h2>
            <label className="check-line">
              <input type="checkbox" checked={smartFill} onChange={(e) => setSmartFill(e.target.checked)} /> 智慧填寫建議
            </label>
            <p className="muted small">
              用同一個範本建立的頁面，在同一個標題下輸入開頭相似的內容時，會根據其他頁面已有、這一頁還沒有的句子提供建議。按 Tab 或點選填入，Esc 略過。
            </p>
          </section>

          <section className="settings-card">
            <h2>離線資料與備份</h2>
            <p>
              EYES 是<b>離線優先</b>的：所有物件都儲存在這台裝置的本機資料庫，不需要帳號或網路。
              {usage && <> 目前使用 {usage}。</>}
            </p>
            <p className="muted small">
              {isTauri() ? '桌面／手機 App 的資料存放在應用程式資料夾中。' : '瀏覽器版本的資料存放在此網站的 IndexedDB。'}
              {persisted === false && ' 系統可能在空間不足時清除資料。'}
              {persisted === true && ' 已啟用永久儲存。'}
            </p>
            {persisted === false && (
              <button className="btn small" onClick={async () => setPersisted(await requestPersistence())}>
                要求永久儲存
              </button>
            )}
            <div className="row gap wrap">
              <button className="btn" onClick={() => void doExport(false)}>
                <Icon name="export" /> 匯出此空間
              </button>
              <button className="btn" onClick={() => void doExport(false, false)} title="只有文字和結構，檔案小；還原時不會動到已有的圖片">
                <Icon name="export" /> 匯出此空間（不含圖片）
              </button>
              <button className="btn" onClick={() => void doExport(true)}>
                <Icon name="export" /> 匯出全部
              </button>
              <button className="btn primary" disabled={busy} onClick={() => void doImport()}>
                <Icon name="restore" /> 匯入並合併…
              </button>
            </div>
            <p className="muted small">
              匯入會<b>合併</b>而不是覆蓋：每個物件保留最後修改的版本，刪除記錄也會同步。可以用這個方式在電腦與手機之間交換資料（例如透過隨身碟或雲端硬碟資料夾）。
            </p>
          </section>

          <SyncCard />

          <ToolbarSettings />

          <AnytypeImportCard />

          <section className="settings-card">
            <h2>快捷鍵</h2>
            <table className="shortcuts">
              <tbody>
                {[
                  ['Ctrl K', '搜尋 / 建立物件'],
                  ['Ctrl N', '新增頁面'],
                  ['Ctrl \\', '開關側欄'],
                  ['/', '區塊選單'],
                  ['@', '提及物件'],
                  ['Ctrl B / I / U', '粗體 / 斜體 / 底線'],
                  ['Ctrl Shift S', '刪除線'],
                  ['Ctrl E', '行內程式碼'],
                  ['Tab / Shift Tab', '縮排 / 取消縮排'],
                  ['# ␣  - ␣  [] ␣  > ␣', 'Markdown 快捷'],
                ].map(([k, v]) => (
                  <tr key={k}>
                    <td>
                      <span className="kbd">{k}</span>
                    </td>
                    <td>{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <p className="muted small center">EYES {__APP_VERSION__} · A place to store and watch your thoughts grow.</p>
          <p className="muted small center credits">
            像素表情符號：Pixymoji（spicygame，CC0）；其餘由 Noto Emoji（Google，Apache License 2.0）縮成像素風格。
            純純寫作匯入使用 7-Zip（Igor Pavlov，GNU LGPL + unRAR 限制，經 7z-wasm 編譯）與 SQLite（公有領域，經 sql.js，MIT）。
          </p>
        </div>
      </div>
      {iconPop.anchor && (
        <Popover anchor={iconPop.anchor} onClose={iconPop.close} width={320}>
          <div className="menu space-avatar-menu">
            <p className="muted small">空間頭像不一定要設定；可以用一張圖片。</p>
            <AvatarUpload
              onPick={(icon) => {
                void updateSpace(space.space.id, { icon });
                iconPop.close();
              }}
            />
            {fileRef(space.space.icon) && (
              <button
                className="menu-item danger"
                onClick={() => {
                  void updateSpace(space.space.id, { icon: '' });
                  iconPop.close();
                }}
              >
                <Icon name="close" /> 移除頭像
              </button>
            )}
          </div>
        </Popover>
      )}
    </div>
  );
}
