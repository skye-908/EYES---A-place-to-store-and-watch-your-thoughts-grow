import { useEffect, useState, type ReactNode } from 'react';
import type { EyesObject } from '../db/schema';
import { updateObject } from '../db/repo';
import { useSpace } from '../state/space';
import { backButton, navigate, openObject, parseHash, useRoute, routeHash } from '../state/router';
import { norm, pathOf, stepPath, useTabs } from '../state/tabs';
import { useUI } from '../state/ui';
import { Emo, Icon, MenuList, ObjIcon, Popover, relativeTime, usePopover } from './common';
import { createWithTemplate } from './newObject';
import { ObjectMenuButton } from './ObjectPage';
import { displayName } from './sets/SetView';
import { TabsButton, pageLabel } from './TabsPanel';
import { useSync } from '../sync/controller';
import { tx } from '../i18n';

function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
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

/** A page gone through on the way here. */
function Crumb({ hash }: { hash: string }) {
  const { icon, title } = pageLabel(useSpace(), hash);
  return (
    <>
      <button className="crumb past hide-mobile" title={title} onClick={() => navigate(parseHash(hash))}>
        {typeof icon === 'string' ? <Emo e={icon} /> : icon} <span className="ellipsis">{title}</span>
      </button>
      <span className="crumb-sep hide-mobile">/</span>
    </>
  );
}

const PAST = 3;
/** The pages gone through in this tab to the one shown (computer; the phone shows only that one). */
function Path() {
  const space = useSpace();
  const here = norm(routeHash(useRoute()));
  const tab = useTabs((s) => s.tabs.find((t) => t.id === s.activeId));
  const more = usePopover();
  const past = stepPath(tab ? pathOf(tab) : [], here)
    .slice(0, -1)
    .filter((h) => {
      const r = parseHash(h);
      if (r.name === 'type') return space.types.has(r.id);
      if (r.name !== 'object') return true;
      const o = space.objects.get(r.id);
      return !!o && !o.isArchived;
    });
  const early = past.slice(0, -PAST);
  return (
    <>
      {early.length > 0 && (
        <>
          <button className="crumb hide-mobile" aria-label={tx('更早的頁面')} title={tx('更早的頁面')} onClick={more.open}>
            …
          </button>
          <span className="crumb-sep hide-mobile">/</span>
        </>
      )}
      {past.slice(-PAST).map((h) => (
        <Crumb key={h} hash={h} />
      ))}
      {more.anchor && (
        <Popover anchor={more.anchor} onClose={more.close} width={240}>
          <MenuList onClose={more.close} items={early.map((h) => ({ label: pageLabel(space, h).title, onClick: () => navigate(parseHash(h)) }))} />
        </Popover>
      )}
    </>
  );
}

/** On a wide touch screen without the sidebar: what the phone has at the bottom (app.css shows it). */
function TouchTools() {
  const { space } = useSpace();
  const openSearch = useUI((s) => s.openSearch);
  return (
    <span className="touch-wide">
      <button className="icon-btn" aria-label={tx('搜尋')} onClick={openSearch}>
        <Icon name="search" />
      </button>
      <button className="icon-btn" aria-label={tx('新增頁面')} onClick={() => void createWithTemplate(space.id, `${space.id}:type:page`, {}, undefined, true).then((o) => o && openObject(o.id))}>
        <Icon name="plus" />
      </button>
    </span>
  );
}

export function TopBar({ obj, title, children }: { obj?: EyesObject; title?: string; children?: ReactNode }) {
  const space = useSpace();
  const { sidebarOpen, setSidebar, toggleRelations, relationsPanel } = useUI();
  const online = useOnline();
  const sync = useSync();
  const type = obj ? space.typeOf(obj) : undefined;

  return (
    <header className="topbar">
      <div className="topbar-left">
        {!sidebarOpen && (
          <button className="icon-btn" aria-label={tx('開啟側欄')} onClick={() => setSidebar(true)}>
            <Icon name="menu" />
          </button>
        )}
        <button className="icon-btn hide-mobile" aria-label={tx('上一頁')} onClick={() => backButton()}>
          <Icon name="back" />
        </button>
        <button className="icon-btn hide-mobile" aria-label={tx('下一頁')} onClick={() => history.forward()}>
          <Icon name="forward" />
        </button>
        <TouchTools />
        <nav className="crumbs" aria-label={tx('路徑')}>
          <Path />
          {obj ? (
            <>
              <span className="crumb current">
                <ObjIcon obj={obj} type={type} size={16} /> <span className="ellipsis">{displayName(obj, type?.layout)}</span>
              </span>
            </>
          ) : (
            <span className="crumb current">{title}</span>
          )}
        </nav>
      </div>
      <div className="topbar-right">
        <span
          className={`status-pill ${online ? '' : 'offline'} ${sync.account ? `sync-${sync.state}` : ''}`}
          title={
            !online
              ? tx('離線中：照常使用，資料存在本機')
              : sync.account
                ? sync.state === 'syncing'
                  ? tx('正在與 Google 雲端硬碟同步…')
                  : sync.state === 'error'
                    ? tx('同步失敗：{0}', sync.message)
                    : tx('已與 Google 雲端硬碟同步') + (sync.lastSync ? tx('（{0}）', relativeTime(sync.lastSync)) : '')
                : tx('所有資料儲存在本機，不需網路')
          }
        >
          <span className="dot" />
          <span className="status-text">{!online ? tx('離線') : sync.account ? (sync.state === 'syncing' ? tx('同步中') : sync.state === 'error' ? tx('同步失敗') : tx('已同步')) : tx('本機儲存')}</span>
        </span>
        {obj && <span className="muted small hide-mobile">{tx('已編輯')} {relativeTime(obj.updatedAt)}</span>}
        {children}
        {obj && (
          <>
            <button
              className={`icon-btn ${obj.isFavorite ? 'on star' : ''}`}
              aria-label={obj.isFavorite ? tx('取消最愛') : tx('加入最愛')}
              aria-pressed={obj.isFavorite}
              title={tx('最愛')}
              onClick={() => void updateObject(obj.id, { isFavorite: !obj.isFavorite })}
            >
              <Icon name="star" />
            </button>
            <button className={`icon-btn ${relationsPanel ? 'on' : ''}`} aria-label={tx('屬性')} title={tx('屬性')} aria-pressed={relationsPanel} onClick={toggleRelations}>
              <Icon name="relations" />
            </button>
            <ObjectMenuButton obj={obj} />
          </>
        )}
        <TabsButton />
      </div>
    </header>
  );
}
