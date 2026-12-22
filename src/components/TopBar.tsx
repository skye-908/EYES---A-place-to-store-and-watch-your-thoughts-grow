import { useEffect, useState, type ReactNode } from 'react';
import type { EyesObject } from '../db/schema';
import { updateObject } from '../db/repo';
import { useSpace } from '../state/space';
import { navigate } from '../state/router';
import { useUI } from '../state/ui';
import { Icon, ObjIcon, relativeTime } from './common';
import { ObjectMenuButton } from './ObjectPage';
import { displayName } from './sets/SetView';
import { TabsButton } from './TabsPanel';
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
        <button className="icon-btn hide-mobile" aria-label={tx('上一頁')} onClick={() => history.back()}>
          <Icon name="back" />
        </button>
        <button className="icon-btn hide-mobile" aria-label={tx('下一頁')} onClick={() => history.forward()}>
          <Icon name="forward" />
        </button>
        <nav className="crumbs" aria-label={tx('路徑')}>
          {obj ? (
            <>
              {type && (
                <button className="crumb hide-mobile" onClick={() => navigate({ name: 'type', id: type.id })}>
                  {type.icon} {type.pluralName}
                </button>
              )}
              {type && <span className="crumb-sep hide-mobile">/</span>}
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
            <button className={`icon-btn ${relationsPanel ? 'on' : ''}`} aria-label={tx('關聯')} title={tx('關聯')} aria-pressed={relationsPanel} onClick={toggleRelations}>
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
