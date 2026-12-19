import { useEffect, type ReactNode } from 'react';
import { useBackClose } from '../state/backClose';
import { parseHash } from '../state/router';
import { useSpace } from '../state/space';
import { useTabs, type Tab } from '../state/tabs';
import { Icon, ObjIcon } from './common';
import { displayName } from './sets/SetView';

const PAGE_LABEL: Record<string, [string, string]> = {
  home: ['🏠', '首頁'],
  graph: ['🕸️', '關係圖'],
  bin: ['🗑️', '垃圾桶'],
  settings: ['⚙️', '設定'],
};

function TabRow({ tab, active }: { tab: Tab; active: boolean }) {
  const space = useSpace();
  const { switchTo, close, setPanel } = useTabs();
  const route = parseHash(tab.hash);
  let icon: ReactNode = '📄';
  let title = '';
  let sub = '';
  if (route.name === 'object') {
    const o = space.objects.get(route.id);
    const type = o ? space.typeOf(o) : undefined;
    if (o && !o.deletedAt) {
      icon = <ObjIcon obj={o} type={type} size={20} />;
      title = displayName(o, type?.layout);
      sub = type?.name ?? '';
    } else {
      icon = '❔';
      title = '找不到物件';
      sub = '已刪除或在其他空間';
    }
  } else if (route.name === 'type') {
    const t = space.types.get(route.id);
    icon = t?.icon ?? '🏷️';
    title = t?.name ?? '類型';
    sub = '類型';
  } else if (route.name === 'library') {
    icon = '📚';
    title = route.tab === 'relations' ? '資料庫：關聯' : '資料庫：類型';
  } else {
    [icon, title] = PAGE_LABEL[route.name] ?? ['📄', ''];
  }

  return (
    <div className={`tab-row ${active ? 'active' : ''}`} role="listitem">
      <button
        className="tab-main"
        aria-current={active ? 'page' : undefined}
        onClick={() => {
          switchTo(tab.id);
          setPanel(false);
        }}
      >
        <span className="tab-icon">{icon}</span>
        <span className="tab-text">
          <span className="tab-title ellipsis">{title}</span>
          {sub && <span className="tab-sub ellipsis">{sub}</span>}
        </span>
      </button>
      <button className="icon-btn small" aria-label={`關閉分頁 ${title}`} onClick={() => close(tab.id)}>
        <Icon name="close" size={15} />
      </button>
    </div>
  );
}

/** Right-hand drawer listing the open tabs. */
export function TabsPanel() {
  const { tabs, activeId, panelOpen, setPanel, openInNewTab, closeOthers } = useTabs();
  useBackClose(panelOpen, () => setPanel(false));

  useEffect(() => {
    if (!panelOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPanel(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panelOpen, setPanel]);

  if (!panelOpen) return null;
  return (
    <>
      <div className="scrim tabs-scrim" onClick={() => setPanel(false)} />
      <aside className="tabs-panel" aria-label="分頁">
        <header className="tabs-head">
          <span className="tabs-heading">分頁 · {tabs.length}</span>
          <button className="icon-btn" aria-label="關閉分頁列表" onClick={() => setPanel(false)}>
            <Icon name="close" />
          </button>
        </header>
        <div className="tabs-list" role="list">
          {tabs.map((t) => (
            <TabRow key={t.id} tab={t} active={t.id === activeId} />
          ))}
        </div>
        <footer className="tabs-foot">
          <button
            className="btn small"
            onClick={() => {
              openInNewTab('#/');
              setPanel(false);
            }}
          >
            <Icon name="plus" size={14} /> 新分頁
          </button>
          <button className="btn small" disabled={tabs.length < 2} onClick={() => closeOthers(activeId)}>
            關閉其他
          </button>
        </footer>
        <p className="tabs-hint muted">長按連結或卡片可「在新分頁開啟」</p>
      </aside>
    </>
  );
}

/** The top-bar button that opens the drawer, with the number of tabs. */
export function TabsButton() {
  const { tabs, setPanel } = useTabs();
  return (
    <button className="icon-btn tabs-btn" aria-label={`分頁（${tabs.length}）`} title="分頁" onClick={() => setPanel(true)}>
      <span className="tabs-count">{tabs.length}</span>
    </button>
  );
}
