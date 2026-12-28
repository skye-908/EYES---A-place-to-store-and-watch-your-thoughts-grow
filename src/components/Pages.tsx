import { hasDesk } from '../lib/desk';
import { GREETING_SLOTS, greetingComma, greetingFor, greetingSlot } from '../lib/greeting';
import { hasPhonePet } from '../lib/phonePet';
import { PetApps } from './PetApps';
import { useEffect, useRef, useState } from 'react';
import { addFile, deleteForever, deleteSpace, ensureHome, addSharedToHome, addTasksToHome, moveEditTodosIntoHome, setArchived, setGreeting, setGreetingCover, updateObject, updateSpace } from '../db/repo';
import { CoverPicker, downscaleImage } from './ObjectPage';
import { ImageCropper } from './ImageCropper';
import type { Block, EyesObject, Space } from '../db/schema';
import { cardShow, showCardAs, type CardShow } from '../lib/blocks';
import { newId } from '../lib/id';
import { htmlToText } from '../lib/sanitize';
import { SLASH_ITEMS } from './editor/blockTypes';
import { BlockEditor } from './editor/BlockEditor';
import { exportBackup, importBackup, parseBackup } from '../db/backup';
import { getMeta, requestPersistence } from '../db/db';
import { openBinaryFiles, openTextFile, saveTextFile, isTauri } from '../lib/platform';
import { useSpace } from '../state/space';
import { navigate, openObject } from '../state/router';
import { useUI, type FontChoice, type Theme } from '../state/ui';
import { AnytypeImportCard } from './AnytypeImport';
import { SyncCard } from './SyncCard';
import { UpdateCard } from './Update';
import { ToolbarSettings } from './ToolbarSettings';
import { clearCustomFont, setCustomFont } from '../lib/customFont';
import { Cover, Emo, EmoText, EmojiPicker, Icon, MenuList, ObjIcon, Popover, SpaceAvatar, formatDate, relativeTime, usePopover } from './common';
import { fileRef } from './useFile';
import { TopBar } from './TopBar';
import { displayName } from './sets/SetView';
import { appAlert, appConfirm } from './dialogs';
import { TabInk, relook, useArrive } from './motion';
import { createWithTemplate } from './newObject';
import { dataUrlBytes } from '../lib/files';
import { langSetting, setLang, tx, type LangSetting } from '../i18n';

// ---------------------------------------------------------------- home

/** The home cover's shape (width : height), the same on every screen, so a cropped picture fits it exactly. */
export const HOME_COVER_ASPECT = 3;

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
      <h3>{tx('首頁問候語與封面')}</h3>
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
          title={tx('{0}的首頁封面', GREETING_SLOTS[coverFor].label)}
          onClose={() => setCropFile(null)}
          onDone={async (dataUrl) => {
            const slot = coverFor;
            setCropFile(null);
            const data = dataUrlBytes(dataUrl);
            const id = await addFile(space.id, tx('首頁封面-{0}.jpg', GREETING_SLOTS[slot].label), 'image/jpeg', data);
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
            aria-label={tx('{0}問候語', s.label)}
            placeholder={s.text}
            defaultValue={space.greetings?.[i] ?? ''}
            key={`${space.greetings?.[i] ?? ''}`}
            onBlur={(e) => save(i, e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
          <span className="greeting-cover">
            {space.greetingCovers?.[i] ? (
              <>
                <button className="greeting-cover-thumb" aria-label={tx('更換{0}的封面', s.label)} title={tx('更換封面')} onClick={(e) => (e.preventDefault(), pickCover(i))}>
                  <Cover className="greeting-cover-img" cover={space.greetingCovers[i]} />
                </button>
                <button
                  className="icon-btn tiny"
                  aria-label={tx('移除{0}的封面', s.label)}
                  title={tx('移除封面')}
                  onClick={(e) => {
                    e.preventDefault();
                    void setGreetingCover(space.id, i, '');
                  }}
                >
                  <Icon name="close" size={12} />
                </button>
              </>
            ) : (
              <button className="btn small ghost" aria-label={tx('{0}的封面', s.label)} onClick={(e) => (e.preventDefault(), pickCover(i))}>
                {tx('＋ 封面')}
              </button>
            )}
          </span>
        </label>
      ))}
      <p className="muted small">{tx('留空就用預設的問候語。各時段可以有自己的首頁封面（沒有設定的時段用首頁本身的封面）。')}</p>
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
    else if (!home.relations.__sharedBlock) void addSharedToHome(home.id);
    else if (!home.relations.__tasksBlock) void addTasksToHome(home.id);
  }, [home, space.space.id]);
  const hidden = new Set(homeHidden(home));
  const arrive = useArrive();

  return (
    <div className="main">
      <TopBar title={tx('首頁')} />
      <div className="page-scroll">
        {cover && (
          <Cover className="cover home-cover" cover={cover}>
            {editing && slotCover && <span className="cover-slot-note">{tx('此時段的封面（在設定中更改）')}</span>}
            {editing && !slotCover && (
              <div className="cover-actions home-cover-actions">
                <button className="btn small glass" onClick={coverPop.open}>
                  {tx('更換封面')}
                </button>
                <button className="btn small glass" onClick={() => home && void updateObject(home.id, { cover: "" })}>
                  {tx('移除')}
                </button>
              </div>
            )}
          </Cover>
        )}
        <div className={`home ${editing ? 'home-editing' : ''} ${cover ? 'has-cover' : ''}${arrive}`}>
          {home?.icon && (
            <button className="home-avatar" aria-label={tx('首頁頭像')} onClick={(e) => editing && avatarPop.open(e)} disabled={!editing}>
              <ObjIcon obj={home} size={72} />
            </button>
          )}
          {editing && home && (
            <div className="row gap wrap home-look">
              <button className="btn ghost small" onClick={coverPop.open}>
                🖼 {home.cover ? tx('更換封面') : tx('新增封面')}
              </button>
              <button className="btn ghost small" onClick={avatarPop.open}>
                😀 {home.icon ? tx('更換頭像') : tx('新增頭像')}
              </button>
            </div>
          )}
          <div className="home-head">
            <h1 className="home-greet">
              {greet}
              {greetingComma(greet)}
              <span className="muted home-space">
                <SpaceAvatar icon={space.space.icon} size={30} /> {space.space.name}
              </span>
            </h1>
            <button className={`btn small ${editing ? 'primary' : 'ghost'}`} aria-pressed={editing} onClick={() => setEditing(!editing)}>
              {editing ? (
                <>
                  <Icon name="check" size={14} /> {tx('完成')}
                </>
              ) : (
                <>
                  <Icon name="settings" size={14} /> {tx('編輯首頁')}
                </>
              )}
            </button>
          </div>
          <button className="home-search" onClick={openSearch}>
            <Icon name="search" /> {tx('搜尋或建立物件…')} <span className="kbd hide-mobile">Ctrl K</span>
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
                        const o = await createWithTemplate(space.space.id, t.id, {}, undefined, t.id === `${space.space.id}:type:page`);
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
        <EmoText text={tx('📷 上傳圖片作為頭像')} />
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
  quick: { label: tx('快速建立'), icon: '⚡' },
};

/** 編輯首頁: the home page's widgets as a list to reorder, remove and add to. */
function HomeEditor({ home }: { home: EyesObject }) {
  const space = useSpace();
  const pickObject = useUI((s) => s.pickObject);
  const addPop = usePopover();
  const hidden = homeHidden(home);
  const setHidden = (fn: (list: string[]) => string[]) =>
    void updateObject(home.id, (cur) => ({ relations: { ...cur.relations, __homeHidden: fn(homeHidden(cur)) } }));
  const blocks = home.blocks;
  // Each change is made to the blocks as saved: two quick changes (方塊 on two
  // cards, say) must not undo each other.
  const changeBlocks = (fn: (list: Block[]) => Block[]) => void updateObject(home.id, (cur) => ({ blocks: fn(cur.blocks) }));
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
  const label = (b: Block): { icon: string; text: string; isSet?: boolean } => {
    if (b.type === 'favorites') return { icon: '⭐', text: tx('我的最愛') };
    if (b.type === 'recent') return { icon: '🕘', text: tx('最近編輯') };
    if (b.type === 'activity') return { icon: '🗓️', text: tx('編輯紀錄') };
    if (b.type === 'editTodos') return { icon: '🔖', text: tx('繼續編輯...') };
    if (b.type === 'shared') return { icon: '📥', text: tx('已分享項目') };
    if (b.type === 'tasks') return { icon: '✅', text: tx('任務') };
    if (b.type === 'set' || b.type === 'link') {
      const o = b.targetId ? space.objects.get(b.targetId) : undefined;
      const layout = o && space.typeOf(o)?.layout;
      const isSet = layout === 'set' || layout === 'collection';
      return { icon: isSet ? '▦' : '↗', text: o ? o.name || tx('未命名') : tx('已刪除的物件'), isSet };
    }
    const item = SLASH_ITEMS.find((x) => x.type === b.type);
    const t = htmlToText(b.text).trim();
    return { icon: item?.icon ?? '▫️', text: t ? t.slice(0, 40) : (item?.label ?? b.type) };
  };

  return (
    <div className="home-editor">
      <p className="muted small">{tx('調整首頁顯示的小工具：拖曳 ⠿ 排序，✕ 移除。按「完成」回到首頁。')}</p>
      {Object.entries(HOME_FIXED)
        .filter(([k]) => !hidden.includes(k))
        .map(([k, f]) => (
          <div key={k} className="home-widget-card">
            <span className="home-widget-icon"><Emo e={f.icon} /></span>
            <span className="grow">{f.label}</span>
            <span className="muted small">{tx('固定在上方')}</span>
            <button className="icon-btn tiny" aria-label={tx('移除 {0}', f.label)} onClick={() => setHidden((list) => [...list, k])}>
              <Icon name="close" size={13} />
            </button>
          </div>
        ))}
      <div ref={listRef} role="list" aria-label={tx('首頁小工具')}>
      {blocks.map((b) => {
        const l = label(b);
        // The line shows where it would go (among the other cards).
        const others = drag ? blocks.filter((x) => x.id !== drag.id) : [];
        const oi = others.findIndex((x) => x.id === b.id);
        const dropCls = !drag || oi < 0 ? '' : drag.over === oi ? ' drop-before' : drag.over === others.length && oi === others.length - 1 ? ' drop-after' : '';
        return (
          <div key={b.id} role="listitem" className={`home-widget-card movable${drag?.id === b.id ? ' dragging' : ''}${dropCls}`}>
            <span className="tool-grip" aria-label={tx('拖曳 {0}', l.text)} title={tx('拖曳排序')} onPointerDown={(e) => startDrag(b.id, e)}>
              ⠿
            </span>
            <span className="home-widget-icon"><Emo e={l.icon} /></span>
            <span className="grow ellipsis">{l.text}</span>
            {(b.type === 'link' || b.type === 'set') && (
              <div className="seg small home-tile-seg" role="group" aria-label={tx('{0} 的顯示方式', l.text)}>
                {([...(l.isSet ? [['inline', tx('內嵌')]] : []), ['line', tx('一行')], ['tile', tx('方塊')]] as [CardShow, string][]).map(([how, name]) => {
                  const on = cardShow(b, !!l.isSet) === how;
                  return (
                    <button key={how} className={on ? 'on' : ''} aria-pressed={on} onClick={() => changeBlocks((cur) => cur.map((x) => (x.id === b.id ? { ...x, ...showCardAs(how) } : x)))}>
                      {name}
                    </button>
                  );
                })}
                <TabInk />
              </div>
            )}
            <button className="icon-btn tiny" aria-label={tx('移除 {0}', l.text)} onClick={() => changeBlocks((cur) => cur.filter((x) => x.id !== b.id))}>
              <Icon name="close" size={13} />
            </button>
          </div>
        );
      })}
      </div>
      {blocks.length === 0 && hidden.length === Object.keys(HOME_FIXED).length && <div className="menu-empty">{tx('首頁是空的')}</div>}
      <button className="btn ghost full home-widget-add" onClick={addPop.open}>
        <Icon name="plus" /> {tx('新增小工具')}
      </button>
      {addPop.anchor && (
        <Popover anchor={addPop.anchor} onClose={addPop.close} width={250}>
          <MenuList
            onClose={addPop.close}
            items={[
              { label: tx('我的最愛'), icon: '⭐', onClick: () => add({ id: newId('b'), type: 'favorites', text: '', limit: 8 }) },
              { label: tx('最近編輯'), icon: '🕘', onClick: () => add({ id: newId('b'), type: 'recent', text: '', limit: 8 }) },
              { label: tx('編輯紀錄'), icon: '🗓️', onClick: () => add({ id: newId('b'), type: 'activity', text: '' }) },
              {
                label: tx('內嵌集合…'),
                icon: '▦',
                onClick: () => pickObject(tx('選擇集合查詢或收藏集'), (id) => add({ id: newId('b'), type: 'set', text: '', targetId: id })),
              },
              { label: tx('連結物件…'), icon: '↗', onClick: () => pickObject(tx('連結到物件'), (id) => add({ id: newId('b'), type: 'link', text: '', targetId: id })) },
              { label: tx('文字'), icon: 'Aa', onClick: () => add({ id: newId('b'), type: 'text', text: '' }) },
              { label: tx('標題'), icon: 'H2', onClick: () => add({ id: newId('b'), type: 'h2', text: tx('標題') }) },
              { label: tx('分隔線'), icon: '—', onClick: () => add({ id: newId('b'), type: 'divider', text: '' }) },
              // Last, as they come and go: the others must not move under the finger.
              ...Object.entries(HOME_FIXED)
                .filter(([k]) => hidden.includes(k))
                .map(([k, f]) => ({ label: f.label, icon: f.icon, onClick: () => setHidden((list) => list.filter((x) => x !== k)) })),
              ...(blocks.some((b) => b.type === 'editTodos') ? [] : [{ label: tx('繼續編輯...'), icon: '🔖', onClick: () => add({ id: newId('b'), type: 'editTodos', text: '' }) }]),
              ...(blocks.some((b) => b.type === 'shared') ? [] : [{ label: tx('已分享項目'), icon: '📥', onClick: () => add({ id: newId('b'), type: 'shared', text: '' }) }]),
              ...(blocks.some((b) => b.type === 'tasks') ? [] : [{ label: tx('任務'), icon: '✅', onClick: () => add({ id: newId('b'), type: 'tasks', text: '' }) }]),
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
  const arriving = useArrive();
  return (
    <div className="main">
      <TopBar title={tx('垃圾桶')} />
      <div className="page-scroll">
        <div className="page-inner narrow">
          <h1 className="page-title"><EmoText text={tx('🗑 垃圾桶')} /></h1>
          <p className="muted">{tx('移到垃圾桶的物件仍保留在裝置上，可以還原；永久刪除後只會留下同步用的刪除記錄。')}</p>
          {archived.length > 0 && (
            <div className="row gap">
              <button
                className="btn"
                onClick={() => {
                  void setArchived(ids, false);
                  setSel(new Set());
                }}
              >
                <Icon name="restore" /> {sel.size ? tx('還原 {0} 個', sel.size) : tx('全部還原')}
              </button>
              <button
                className="btn danger"
                onClick={async () => {
                  if (!(await appConfirm(tx('永久刪除 {0} 個物件？此操作無法復原。', ids.length), { ok: tx('永久刪除'), danger: true }))) return;
                  void deleteForever(ids);
                  setSel(new Set());
                }}
              >
                <Icon name="bin" /> {sel.size ? tx('永久刪除 {0} 個', sel.size) : tx('清空垃圾桶')}
              </button>
            </div>
          )}
          <div className={`home-list bin-list${archived.length ? arriving : ''}`}>
            {archived.map((o) => {
              const type = space.typeOf(o);
              return (
                <div key={o.id} className="home-row">
                  <input type="checkbox" checked={sel.has(o.id)} onChange={() => toggle(o.id)} aria-label={tx('選取')} />
                  <button className="row-link grow" onClick={() => openObject(o.id)}>
                    <ObjIcon obj={o} type={type} /> <span className="ellipsis">{displayName(o, type?.layout)}</span>
                  </button>
                  <span className="muted small">{relativeTime(o.updatedAt)}</span>
                </div>
              );
            })}
            {archived.length === 0 && <div className="menu-empty">{tx('垃圾桶是空的')}</div>}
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
      showToast(tx('已套用英文字體'));
    } catch (e) {
      void appAlert(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <h3 className="settings-sub">{tx('英文字體')}</h3>
      <div className="row gap wrap">
        {name ? (
          <>
            <span className="chip on" title={name}>
              {name}
            </span>
            <button className="btn small" disabled={busy} onClick={() => void pick()}>
              {tx('更換…')}
            </button>
            <button
              className="btn small"
              disabled={busy}
              onClick={() =>
                void clearCustomFont().then(() => {
                  setName(null);
                  showToast(tx('已改回預設英文字體'));
                })
              }
            >
              {tx('移除')}
            </button>
          </>
        ) : (
          <button className="btn small" disabled={busy} onClick={() => void pick()}>
            {tx('選擇字型檔…')}
          </button>
        )}
      </div>
      <p className="muted small">
        {tx('英文使用你選的字型檔（.ttf／.otf／.woff2），中文仍依上面的字體設定。Android 的 App 內頁無法讀取手機佈景主題換的系統字體，可以改在這裡選擇同一個字型檔。字型只存在這台裝置。')}
      </p>
    </>
  );
}

export function Settings() {
  const space = useSpace();
  const { theme, setTheme, font, setFont, smartFill, setSmartFill, motion, setMotion, motionStyle, setMotionStyle, pet, setPet, petDesk, setPetDesk, petDrift, setPetDrift, petTalk, setPetTalk, petAware, setPetAware, headingPanels, setHeadingPanels, headingMark, setHeadingMark, emojiStyle, setEmojiStyle, showToast, setSpace } = useUI();
  const iconPop = usePopover();
  const arriving = useArrive();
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
      showToast(tx('正在準備備份…'));
      const data = await exportBackup(all ? undefined : space.space.id, withFiles);
      let shown = -1;
      const ok = await saveTextFile(`EYES-${all ? tx('全部') : space.space.name}${withFiles ? '' : tx('-不含圖片')}-${stamp}.json`, JSON.stringify(data), 'json', (done) => {
        const pct = Math.floor(done * 10) * 10;
        if (pct !== shown && pct < 100) showToast(tx('正在匯出備份… {0}%', pct));
        shown = pct;
      });
      if (ok) showToast(tx('備份已匯出'));
    } catch (e) {
      void appAlert(tx('匯出失敗：{0}', e instanceof Error ? e.message : String(e)));
    }
  };

  const doImport = async () => {
    setBusy(true);
    try {
      const text = await openTextFile('json');
      if (!text) return;
      const stats = await importBackup(parseBackup(text));
      showToast(tx('合併完成：新增 {0}、更新 {1}、略過 {2}', stats.added, stats.updated, stats.skipped));
    } catch (e) {
      void appAlert(tx('匯入失敗：{0}', e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="main">
      <TopBar title={tx('設定')} />
      <div className="page-scroll">
        <div className={`page-inner narrow settings${arriving}`}>
          <h1 className="page-title">{tx('設定')}</h1>

          <section className="settings-card">
            <h2>{tx('空間')}</h2>
            <div className="row gap">
              <button className="space-avatar-btn" onClick={iconPop.open} aria-label={tx('空間頭像')} title={tx('空間頭像（選填）')}>
                <SpaceAvatar icon={space.space.icon} size={48} placeholder={<Icon name="plus" size={18} />} />
              </button>
              <input
                className="input grow"
                defaultValue={space.space.name}
                key={space.space.id}
                aria-label={tx('空間名稱')}
                onBlur={(e) => e.target.value.trim() && void updateSpace(space.space.id, { name: e.target.value.trim() })}
              />
            </div>
            <p className="muted small">{tx('建立於')} {formatDate(space.space.createdAt)} · {space.all.length} {tx('個物件')}</p>
            <GreetingSettings space={space.space} />
            {space.spaces.length > 1 && (
              <button
                className="btn danger small"
                onClick={async () => {
                  if (!(await appConfirm(tx('刪除空間「{0}」與其中所有物件？', space.space.name), { ok: tx('刪除空間'), danger: true }))) return;
                  const other = space.spaces.find((s) => s.id !== space.space.id)!;
                  void deleteSpace(space.space.id).then(() => {
                    setSpace(other.id);
                    navigate({ name: 'home' }, true);
                  });
                }}
              >
                {tx('刪除此空間')}
              </button>
            )}
          </section>

          <section className="settings-card">
            <h2>{tx('外觀')}</h2>
            <div className="theme-choices" role="group" aria-label={tx('主題')}>
              {(
                [
                  ['light', tx('白天世界')],
                  ['dark', tx('EYES終端')],
                  ['glitch', tx('故障訊號')],
                  ['mint', tx('漠視')],
                  ['system', tx('跟隨系統')],
                ] as [Theme, string][]
              ).map(([k, label]) => (
                <button key={k} className={`theme-choice${theme === k ? ' on' : ''}`} aria-pressed={theme === k} onClick={(e) => relook(e.currentTarget, () => setTheme(k))}>
                  <span className="theme-sample" aria-hidden="true">
                    {(k === 'system' ? (['light', 'dark'] as const) : [k]).map((name) => (
                      <span key={name} data-theme={name}>
                        <i />
                        <i />
                        <i />
                      </span>
                    ))}
                  </span>
                  {label}
                </button>
              ))}
            </div>
            <p className="muted small">{tx('跟隨系統：淺色時用「白天世界」，深色時用「EYES終端」。')}</p>
            {/* In both languages, so it can be found whichever the interface is in. */}
            <h3 className="settings-sub">語言 / Language</h3>
            <div className="seg" role="group" aria-label="語言 / Language">
              {(
                [
                  ['auto', tx('跟隨系統')],
                  ['zh', '繁體中文'],
                  ['en', 'English'],
                ] as [LangSetting, string][]
              ).map(([k, label]) => (
                <button key={k} className={langSetting() === k ? 'on' : ''} aria-pressed={langSetting() === k} onClick={() => k !== langSetting() && setLang(k)}>
                  {label}
                </button>
              ))}
              <TabInk />
            </div>
            <h3 className="settings-sub">{tx('字體')}</h3>
            <div className="seg" role="group" aria-label={tx('字體')}>
              {(
                [
                  ['wenkai', tx('霞鶩文楷')],
                  ['system', tx('跟隨系統')],
                ] as [FontChoice, string][]
              ).map(([k, label]) => (
                <button key={k} className={font === k ? 'on' : ''} aria-pressed={font === k} onClick={() => setFont(k)}>
                  {label}
                </button>
              ))}
              <TabInk />
            </div>
            <CustomFontRow />
            <h3 className="settings-sub">{tx('表情符號')}</h3>
            <div className="row gap wrap emoji-style-row">
              <div className="seg" role="group" aria-label={tx('表情符號樣式')}>
                {(
                  [
                    ['pixel', tx('像素')],
                    ['standard', tx('標準')],
                  ] as const
                ).map(([k, label]) => (
                  <button key={k} className={emojiStyle === k ? 'on' : ''} aria-pressed={emojiStyle === k} onClick={() => setEmojiStyle(k)}>
                    {label}
                  </button>
                ))}
                <TabInk />
              </div>
              <span className="emoji-style-preview" aria-hidden="true">
                <EmoText text="😀🐱🍎⭐👶🎮" />
              </span>
            </div>
            <p className="muted small">{tx('像素：圖示、選單與表情符號選擇器用像素風格的表情（像素包裡沒有的仍用標準樣式）。內文裡打的表情符號維持標準樣式。')}</p>
            <h3 className="settings-sub">{tx('頁面')}</h3>
            <label className="check-line">
              <input type="checkbox" checked={headingPanels} onChange={(e) => setHeadingPanels(e.target.checked)} /> {tx('標題背景板')}
            </label>
            <p className="muted small">{tx('標題 1 與其下方的內容（直到下一個標題 1）組成一張卡片；標題 2、標題 3 在標題旁加上標示線。')}</p>
            <div className="row gap wrap heading-mark-row">
              <span>{tx('標題文字底色')}</span>
              <div className="seg small" role="group" aria-label={tx('標題文字底色')}>
                {(
                  [
                    ['marker', tx('螢光筆')],
                    ['band', tx('底色')],
                    ['off', tx('關閉')],
                  ] as const
                ).map(([k, label]) => (
                  <button key={k} className={headingMark === k ? 'on' : ''} aria-pressed={headingMark === k} onClick={() => setHeadingMark(k)}>
                    {label}
                  </button>
                ))}
                <TabInk />
              </div>
            </div>
            <p className="muted small">{tx('標題 1 的文字後方加上一道顏色（跟著文字顏色），只在文字底下，換行也跟著。')}</p>

            <h3 className="settings-sub">{tx('動畫')}</h3>
            <label className="check-line">
              <input type="checkbox" checked={motion} onChange={(e) => setMotion(e.target.checked)} /> {tx('介面動畫')}
            </label>
            {motion && (
              <div className="seg small motion-style" role="group" aria-label={tx('動畫風格')}>
                {(
                  [
                    ['smooth', tx('俐落流暢')],
                    ['terminal', tx('終端機')],
                  ] as const
                ).map(([k, label]) => (
                  <button key={k} className={motionStyle === k ? 'on' : ''} aria-pressed={motionStyle === k} onClick={() => {
                    // Chosen: the page shows itself once more, in that style.
                    setMotionStyle(k);
                    relook(null, () => undefined, 'page');
                  }}>
                    {label}
                  </button>
                ))}
                <TabInk />
              </div>
            )}
            {motion && <p className="muted small">{tx('俐落流暢：卡片展開成頁面，清單依序進場。終端機：畫面逐行掃描、逐格顯示。')}</p>}
            <p className="muted small">{tx('頁面切換、對話框、按鈕與新區塊的動畫。系統設定為「減少動態效果」時會自動關閉。')}</p>

            <h3 className="settings-sub">{tx('桌寵')}</h3>
            <label className="check-line">
              <input type="checkbox" checked={pet} onChange={(e) => setPet(e.target.checked)} /> {tx('顯示桌寵')}
            </label>
            <p className="muted small">{tx('點一下就能問它某樣東西在哪裡、跟什麼有關，拖拽可以換位置。它只搜尋這台裝置上的資料，不需要網路。')}</p>
            {pet && (
              <>
                <label className="check-line">
                  <input type="checkbox" checked={petTalk} onChange={(e) => setPetTalk(e.target.checked)} /> {tx('自己說話')}
                </label>
                <p className="muted small">{tx('打開 EYES、待了一陣子、勾完任務，或是閒置打瞌睡時，桌寵會說一句話，10 秒後消失。')}</p>
              </>
            )}
            {hasPhonePet() && (
              <>
                <label className="check-line">
                  <input type="checkbox" checked={pet && petDesk} disabled={!pet} onChange={(e) => setPetDesk(e.target.checked)} /> {tx('常駐在手機畫面上')}
                </label>
                <p className="muted small">{tx('桌寵會浮在主畫面和其他 App 上面，關掉 EYES 也還在。第一次開啟時，請在手機設定裡允許 EYES「顯示在其他應用程式上層」。拖到畫面下方的 ✕ 會先收起來，下次打開 EYES 再出現。')}</p>
              </>
            )}
            {hasDesk() && (
              <>
                <label className="check-line">
                  <input type="checkbox" checked={pet && petDesk} disabled={!pet} onChange={(e) => setPetDesk(e.target.checked)} /> {tx('常駐在桌面')}
                </label>
                <p className="muted small">{tx('桌寵會離開視窗，待在桌面最上層。這時關掉 EYES 的視窗，EYES 仍會在背景執行；要完全結束，請在桌寵上按右鍵，選「結束 EYES」。')}</p>
              </>
            )}
            {(hasPhonePet() || hasDesk()) && pet && petDesk && (
              <>
                <label className="check-line">
                  <input type="checkbox" checked={petDrift && motion} disabled={!motion} onChange={(e) => setPetDrift(e.target.checked)} /> {tx('閒置時浮游')}
                </label>
                <p className="muted small">{tx('5 分鐘沒有操作時，桌寵會在螢幕上慢慢移動，一有動作就回到原位。需要開啟「介面動畫」。看全螢幕影片或玩遊戲時，桌寵會自動躲起來。')}</p>
                <label className="check-line">
                  <input type="checkbox" checked={petTalk && petAware} disabled={!petTalk} onChange={(e) => setPetAware(e.target.checked)} /> {tx('依正在用的 App 說話')}
                </label>
                <p className="muted small">
                  {tx('打開或久待社交媒體、遊戲、地圖、相簿、筆記等 App 時，桌寵會說對應的話。它只看最前面的 App 是哪一個，不讀畫面內容，不記錄也不上傳。')}{' '}
                  {hasPhonePet()
                    ? tx('第一次開啟時，請在手機設定裡允許 EYES 的「使用情況存取權」。如果那裡的開關按不了，請到手機設定 › 應用程式 › EYES › 右上角選單 › 允許受限制的設定。')
                    : tx('在瀏覽器裡，它看的是視窗標題上的網站名稱。')}
                </p>
                {petTalk && petAware && (
                  <>
                    <p className="muted small">{tx('認不出來的 App 可以自己加：輸入 App 名稱，再選它的分類。')}</p>
                    <PetApps />
                  </>
                )}
              </>
            )}
          </section>

          <section className="settings-card">
            <h2>{tx('編輯')}</h2>
            <label className="check-line">
              <input type="checkbox" checked={smartFill} onChange={(e) => setSmartFill(e.target.checked)} /> {tx('智慧填寫建議')}
            </label>
            <p className="muted small">
              {tx('用同一個範本建立的頁面，在同一個標題下輸入開頭相似的內容時，會根據其他頁面已有、這一頁還沒有的句子提供建議。按 Tab 或點選填入，Esc 略過。')}
            </p>
          </section>

          <section className="settings-card">
            <h2>{tx('離線資料與備份')}</h2>
            <p>
              {tx('EYES 是')}<b>{tx('離線優先')}</b>{tx('的：所有物件都儲存在這台裝置的本機資料庫，不需要帳號或網路。')}
              {usage && <> {tx('目前使用')} {usage}{tx('。')}</>}
            </p>
            <p className="muted small">
              {isTauri() ? tx('桌面／手機 App 的資料存放在應用程式資料夾中。') : tx('瀏覽器版本的資料存放在此網站的 IndexedDB。')}
              {persisted === false && tx(' 系統可能在空間不足時清除資料。')}
              {persisted === true && tx(' 已啟用永久儲存。')}
            </p>
            {persisted === false && (
              <button className="btn small" onClick={async () => setPersisted(await requestPersistence())}>
                {tx('要求永久儲存')}
              </button>
            )}
            <div className="row gap wrap">
              <button className="btn" onClick={() => void doExport(false)}>
                <Icon name="export" /> {tx('匯出此空間')}
              </button>
              <button className="btn" onClick={() => void doExport(false, false)} title={tx('只有文字和結構，檔案小；還原時不會動到已有的圖片')}>
                <Icon name="export" /> {tx('匯出此空間（不含圖片）')}
              </button>
              <button className="btn" onClick={() => void doExport(true)}>
                <Icon name="export" /> {tx('匯出全部')}
              </button>
              <button className="btn primary" disabled={busy} onClick={() => void doImport()}>
                <Icon name="restore" /> {tx('匯入並合併…')}
              </button>
            </div>
            <p className="muted small">
              {tx('匯入會')}<b>{tx('合併')}</b>{tx('而不是覆蓋：每個物件保留最後修改的版本，刪除記錄也會同步。可以用這個方式在電腦與手機之間交換資料（例如透過隨身碟或雲端硬碟資料夾）。')}
            </p>
          </section>

          <SyncCard />

          <UpdateCard />

          <ToolbarSettings />

          <AnytypeImportCard />

          <section className="settings-card">
            <h2>{tx('快捷鍵')}</h2>
            <table className="shortcuts">
              <tbody>
                {[
                  ['Ctrl K', tx('搜尋 / 建立物件')],
                  ['Ctrl N', tx('新增頁面')],
                  ['Ctrl \\', tx('開關側欄')],
                  ['/', tx('區塊選單')],
                  ['@', tx('提及物件')],
                  ['Ctrl B / I / U', tx('粗體 / 斜體 / 底線')],
                  ['Ctrl Shift S', tx('刪除線')],
                  ['Ctrl E', tx('行內程式碼')],
                  ['Tab / Shift Tab', tx('縮排 / 取消縮排')],
                  ['# ␣  - ␣  [] ␣  > ␣', tx('Markdown 快捷')],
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
            {tx('像素表情符號：Pixymoji（spicygame，CC0）；其餘由 Noto Emoji（Google，Apache License 2.0）縮成像素風格。 純純寫作匯入使用 7-Zip（Igor Pavlov，GNU LGPL + unRAR 限制，經 7z-wasm 編譯）與 SQLite（公有領域，經 sql.js，MIT）。')}
          </p>
        </div>
      </div>
      {iconPop.anchor && (
        <Popover anchor={iconPop.anchor} onClose={iconPop.close} width={320}>
          <div className="menu space-avatar-menu">
            <p className="muted small">{tx('空間頭像不一定要設定；可以用一張圖片。')}</p>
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
                <Icon name="close" /> {tx('移除頭像')}
              </button>
            )}
          </div>
        </Popover>
      )}
    </div>
  );
}
