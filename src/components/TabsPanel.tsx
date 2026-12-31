import { useEffect, useRef, type ReactNode } from 'react';
import { holdWorks } from '../lib/platform';
import { useBackClose } from '../state/backClose';
import { canFill, toggleFull, useView } from '../lib/view';
import { useTabOrder } from '../lib/useTabOrder';
import { parseHash } from '../state/router';
import { useSpace } from '../state/space';
import { useTabs, type Tab } from '../state/tabs';
import { Emo, Icon, ObjIcon } from './common';
import { displayName } from './sets/SetView';
import { tx } from '../i18n';

const PAGE_LABEL: Record<string, [string, string]> = {
  home: ['🏠', tx('首頁')],
  graph: ['🕸️', tx('關係圖')],
  bin: ['🗑️', tx('垃圾桶')],
  settings: ['⚙️', tx('設定')],
  continue: ['🔖', tx('繼續編輯...')],
  shared: ['📥', tx('已分享項目')],
  tasks: ['✅', tx('任務')],
  activity: ['🗓️', tx('編輯紀錄')],
  maps: ['🗺️', tx('地圖總覽')],
};

/** A tab's icon, title and subtitle. */
const useTabLabel = (tab: Tab) => pageLabel(useSpace(), tab.hash);
export function pageLabel(space: ReturnType<typeof useSpace>, hash: string): { icon: ReactNode; title: string; sub: string } {
  const route = parseHash(hash);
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
      title = tx('找不到物件');
      sub = tx('已刪除或在其他空間');
    }
  } else if (route.name === 'type') {
    const t = space.types.get(route.id);
    icon = t?.icon ?? '🏷️';
    title = t?.name ?? tx('類型');
    sub = tx('類型');
  } else if (route.name === 'library') {
    icon = '📚';
    title = route.tab === 'relations' ? tx('資料庫：屬性') : tx('資料庫：類型');
  } else if (route.name === 'settings' && route.page) {
    icon = '⚙️';
    title = { pet: tx('桌寵'), 'pet/apps': tx('App 分類'), transfer: tx('匯入與匯出'), quick: tx('快速記錄') }[route.page];
    sub = tx('設定');
  } else {
    [icon, title] = PAGE_LABEL[route.name] ?? ['📄', ''];
  }
  return { icon, title, sub };
}

function TabRow({ tab, active }: { tab: Tab; active: boolean }) {
  const { switchTo, close, setPanel } = useTabs();
  const { icon, title, sub } = useTabLabel(tab);
  return (
    <div className={`tab-row ${active ? 'active' : ''}`} role="listitem" data-tab={tab.id}>
      <button
        className="tab-main"
        aria-current={active ? 'page' : undefined}
        onClick={() => {
          switchTo(tab.id);
          setPanel(false);
        }}
      >
        <span className="tab-icon">{typeof icon === 'string' ? <Emo e={icon} /> : icon}</span>
        <span className="tab-text">
          <span className="tab-title ellipsis">{title}</span>
          {sub && <span className="tab-sub ellipsis">{sub}</span>}
        </span>
      </button>
      <button className="icon-btn small" data-no-drag aria-label={tx('關閉分頁 {0}', title)} onClick={() => close(tab.id)}>
        <Icon name="close" size={15} />
      </button>
    </div>
  );
}

/** Right-hand drawer listing the open tabs. */
export function TabsPanel() {
  const { tabs, activeId, panelOpen, setPanel, openInNewTab, closeOthers, move } = useTabs();
  const list = useRef<HTMLDivElement>(null);
  useTabOrder(list, false, panelOpen, move);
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
      <aside className="tabs-panel" aria-label={tx('分頁')}>
        <header className="tabs-head">
          <span className="tabs-heading">{tx('分頁 ·')} {tabs.length}</span>
          <button className="icon-btn" aria-label={tx('關閉分頁列表')} onClick={() => setPanel(false)}>
            <Icon name="close" />
          </button>
        </header>
        <div className="tabs-list" role="list" ref={list}>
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
            <Icon name="plus" size={14} /> {tx('新分頁')}
          </button>
          <button className="btn small" disabled={tabs.length < 2} onClick={() => closeOthers(activeId)}>
            {tx('關閉其他')}
          </button>
        </footer>
        <p className="tabs-hint muted">{tx('長按連結或卡片可「在新分頁開啟」')}
          <br />
          {holdWorks() ? tx('長按分頁可拖曳排序') : tx('拖曳分頁可排序')}</p>
      </aside>
    </>
  );
}

/** The top-bar button that opens the drawer, with the number of tabs. */
export function TabsButton() {
  const { tabs, setPanel } = useTabs();
  return (
    <button className="icon-btn tabs-btn" aria-label={tx('分頁（{0}）', tabs.length)} title={tx('分頁')} onClick={() => setPanel(true)}>
      <span className="tabs-count">{tabs.length}</span>
    </button>
  );
}

/** Computer: the tabs along the top of the window, like a browser (phones use the drawer). */
export function TabStrip() {
  const { tabs, activeId, switchTo, close, openInNewTab, move } = useTabs();
  const strip = useRef<HTMLDivElement>(null);
  useTabOrder(strip, true, true, move);
  return (
    <div className="tab-strip" ref={strip} role="tablist" aria-label={tx('分頁')}>
      {tabs.map((t) => (
        <StripTab key={t.id} tab={t} active={t.id === activeId} onOpen={() => switchTo(t.id)} onClose={() => close(t.id)} only={tabs.length === 1} />
      ))}
      <button className="icon-btn small tab-strip-new" aria-label={tx('新分頁')} title={tx('新分頁')} onClick={() => openInNewTab('#/')}>
        <Icon name="plus" size={15} />
      </button>
      {canFill() && <FullButton />}
    </div>
  );
}

/** The whole screen for EYES, and back to its window. */
function FullButton() {
  const full = useView((s) => s.full);
  const label = full ? tx('離開全螢幕') : tx('全螢幕');
  return (
    <button className="icon-btn small tab-strip-full" aria-label={label} aria-pressed={full} title={`${label}（F11）`} onClick={() => void toggleFull()}>
      <Icon name={full ? 'shrink' : 'expand'} size={15} />
    </button>
  );
}

function StripTab({ tab, active, onOpen, onClose, only }: { tab: Tab; active: boolean; onOpen: () => void; onClose: () => void; only: boolean }) {
  const { icon, title } = useTabLabel(tab);
  return (
    <div
      className={`strip-tab ${active ? 'active' : ''}`}
      role="tab"
      data-tab={tab.id}
      aria-selected={active}
      title={title}
      onAuxClick={(e) => e.button === 1 && !only && onClose()}
    >
      <button className="strip-tab-main" onClick={onOpen}>
        <span className="strip-tab-icon">{typeof icon === 'string' ? <Emo e={icon} /> : icon}</span>
        <span className="ellipsis">{title || tx('首頁')}</span>
      </button>
      {!only && (
        <button className="strip-tab-close" data-no-drag aria-label={tx('關閉分頁 {0}', title)} onClick={onClose}>
          <Icon name="close" size={12} />
        </button>
      )}
    </div>
  );
}
