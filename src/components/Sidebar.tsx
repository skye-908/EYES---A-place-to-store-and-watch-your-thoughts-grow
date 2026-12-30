import { useState } from 'react';
import type { EyesObject, Widget } from '../db/schema';
import { addWidget, createSpace, moveWidget, removeWidget, updateWidget } from '../db/repo';
import { useSpace } from '../state/space';
import { navigate, openObject, useRoute } from '../state/router';
import { sidebarCovers, useUI } from '../state/ui';
import { Emo, Icon, MenuList, ObjIcon, Popover, SpaceAvatar, textIcon, usePopover, type MenuItem } from './common';
import { openProps } from './ObjectOpen';
import { Fold, SideInk } from './motion';
import { displayName } from './sets/SetView';
import { sourceObjects, applyView } from '../lib/query';
import { appPrompt } from './dialogs';
import { createWithTemplate } from './newObject';
import { EditTodoList, useEditTodoGroups } from './EditTodos';
import { isDaily } from '../lib/tasks';
import { tx } from '../i18n';

export function Sidebar() {
  const space = useSpace();
  const { setSidebar, openSearch, setSpace } = useUI();
  const route = useRoute();
  const spacePop = usePopover();
  const newPop = usePopover();
  const widgetPop = usePopover();

  const go = (fn: () => void) => {
    fn();
    if (sidebarCovers()) setSidebar(false);
  };

  const createOfType = async (typeId: string) => {
    const o = await createWithTemplate(space.space.id, typeId, {}, undefined, typeId === pageType);
    if (o) go(() => openObject(o.id));
  };

  const pageType = `${space.space.id}:type:page`;

  return (
    <aside className="sidebar" aria-label={tx('側欄')}>
      <div className="sidebar-top">
        <button className="space-btn" onClick={spacePop.open}>
          <SpaceAvatar icon={space.space.icon} />
          <span className="ellipsis">{space.space.name}</span>
          <Icon name="down" size={14} />
        </button>
        <button className="icon-btn" aria-label={tx('收合側欄')} onClick={() => setSidebar(false)}>
          <Icon name="back" />
        </button>
      </div>

      <div className="sidebar-actions">
        <button className="side-action" onClick={() => go(openSearch)}>
          <Icon name="search" /> {tx('搜尋')} <span className="kbd hide-mobile">Ctrl K</span>
        </button>
        <div className="split-btn">
          <button className="side-action grow" onClick={() => void createOfType(pageType)}>
            <Icon name="plus" /> {tx('新增物件')}
          </button>
          <button className="side-action narrow" aria-label={tx('選擇類型')} onClick={newPop.open}>
            <Icon name="down" size={14} />
          </button>
        </div>
        <button className={`side-action ${route.name === 'home' ? 'active' : ''}`} onClick={() => go(() => navigate({ name: 'home' }))}>
          <Icon name="home" /> {tx('首頁')}
        </button>
      </div>

      <div className="widgets">
        {space.widgets.map((w, i) => (
          <WidgetBox key={w.id} w={w} first={i === 0} last={i === space.widgets.length - 1} onNavigate={go} />
        ))}
        <button className="add-widget" onClick={widgetPop.open}>
          <Icon name="plus" size={14} /> {tx('新增小工具')}
        </button>
      </div>

      <nav className="sidebar-bottom">
        <button className={`side-action ${route.name === 'library' || route.name === 'type' ? 'active' : ''}`} onClick={() => go(() => navigate({ name: 'library', tab: 'types' }))}>
          <Icon name="library" /> {tx('資料庫')}
        </button>
        <button className={`side-action ${route.name === 'graph' ? 'active' : ''}`} onClick={() => go(() => navigate({ name: 'graph' }))}>
          <Icon name="graph" /> {tx('關係圖')}
        </button>
        <button className={`side-action ${route.name === 'bin' ? 'active' : ''}`} onClick={() => go(() => navigate({ name: 'bin' }))}>
          <Icon name="bin" /> {tx('垃圾桶')}
        </button>
        <button className={`side-action ${route.name === 'settings' ? 'active' : ''}`} onClick={() => go(() => navigate({ name: 'settings' }))}>
          <Icon name="settings" /> {tx('設定')}
        </button>
      </nav>
      <SideInk />

      {spacePop.anchor && (
        <Popover anchor={spacePop.anchor} onClose={spacePop.close} width={260}>
          <div className="menu">
            <div className="menu-header">{tx('空間')}</div>
            {space.spaces.map((s) => (
              <button
                key={s.id}
                className="menu-item"
                onClick={() => {
                  spacePop.close();
                  go(() => {
                    setSpace(s.id);
                    navigate({ name: 'home' });
                  });
                }}
              >
                <span className="menu-emoji">
                  <SpaceAvatar icon={s.icon} size={18} />
                </span>
                <span className="grow">{s.name}</span>
                {s.id === space.space.id && <Icon name="check" />}
              </button>
            ))}
            <div className="menu-sep" />
            <button
              className="menu-item"
              onClick={async () => {
                spacePop.close();
                const name = await appPrompt(tx('新空間名稱'), tx('新空間'), { ok: tx('建立') });
                if (!name) return;
                const s = await createSpace(name.trim() || tx('新空間'), '');
                go(() => {
                  setSpace(s.id);
                  navigate({ name: 'home' });
                });
              }}
            >
              <Icon name="plus" /> {tx('建立空間')}
            </button>
            <button
              className="menu-item"
              onClick={() => {
                spacePop.close();
                go(() => navigate({ name: 'settings' }));
              }}
            >
              <Icon name="settings" /> {tx('空間設定')}
            </button>
          </div>
        </Popover>
      )}
      {newPop.anchor && (
        <Popover anchor={newPop.anchor} onClose={newPop.close} width={230}>
          <MenuList
            onClose={newPop.close}
            items={space.typeList.map((t) => ({ label: t.name, icon: t.icon, onClick: () => void createOfType(t.id) }))}
          />
        </Popover>
      )}
      {widgetPop.anchor && (
        <Popover anchor={widgetPop.anchor} onClose={widgetPop.close} width={240}>
          <MenuList
            onClose={widgetPop.close}
            items={[
              { label: tx('我的最愛'), icon: '⭐', onClick: () => void addWidget(space.space.id, 'favorites') },
              { label: tx('最近編輯'), icon: '🕘', onClick: () => void addWidget(space.space.id, 'recent') },
              { label: tx('繼續編輯...'), icon: '🔖', onClick: () => void addWidget(space.space.id, 'editTodos') },
              { label: tx('集合查詢'), icon: '🔎', onClick: () => void addWidget(space.space.id, 'sets') },
              { label: tx('收藏集'), icon: '🗂️', onClick: () => void addWidget(space.space.id, 'collections') },
              'sep',
              ...space.typeList
                .filter((t) => t.layout !== 'set' && t.layout !== 'collection')
                .map<MenuItem>((t) => ({ label: tx('類型：{0}', t.pluralName), icon: t.icon, onClick: () => void addWidget(space.space.id, 'type', t.id) })),
            ]}
          />
        </Popover>
      )}
    </aside>
  );
}

function widgetTitle(w: Widget, ctx: ReturnType<typeof useSpace>): { title: string; icon: string; target?: EyesObject } {
  switch (w.kind) {
    case 'favorites':
      return { title: tx('我的最愛'), icon: '⭐' };
    case 'recent':
      return { title: tx('最近編輯'), icon: '🕘' };
    case 'editTodos':
      return { title: tx('繼續編輯...'), icon: '🔖' };
    case 'sets':
      return { title: tx('集合查詢'), icon: '🔎' };
    case 'collections':
      return { title: tx('收藏集'), icon: '🗂️' };
    case 'type': {
      const t = w.targetId ? ctx.types.get(w.targetId) : undefined;
      return { title: t?.pluralName ?? tx('已刪除的類型'), icon: t?.icon ?? '❔' };
    }
    case 'object': {
      const o = w.targetId ? ctx.objects.get(w.targetId) : undefined;
      return { title: o ? displayName(o, ctx.typeOf(o)?.layout) : tx('已刪除的物件'), icon: o ? textIcon(o, ctx.typeOf(o)) : '❔', target: o };
    }
  }
}

function widgetItems(w: Widget, ctx: ReturnType<typeof useSpace>): EyesObject[] {
  const live = ctx.all.filter((o) => !o.isArchived && !o.isTemplate);
  const layoutOf = (o: EyesObject) => ctx.typeOf(o)?.layout;
  switch (w.kind) {
    case 'favorites':
      return live.filter((o) => o.isFavorite).sort((a, b) => a.createdAt - b.createdAt);
    case 'recent':
      return live.filter((o) => !isDaily(o)).sort((a, b) => b.updatedAt - a.updatedAt);
    case 'editTodos':
      return [];
    case 'sets':
      return live.filter((o) => layoutOf(o) === 'set').sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
    case 'collections':
      return live.filter((o) => layoutOf(o) === 'collection').sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
    case 'type':
      return live.filter((o) => o.typeId === w.targetId).sort((a, b) => b.updatedAt - a.updatedAt);
    case 'object': {
      const o = w.targetId ? ctx.objects.get(w.targetId) : undefined;
      if (!o) return [];
      const l = layoutOf(o);
      if ((l === 'set' || l === 'collection') && o.views?.length) {
        const view = o.views.find((v) => v.id === o.activeViewId) ?? o.views[0];
        return applyView(sourceObjects(o, ctx.all), view, ctx, l === 'collection');
      }
      return o.links.map((id) => ctx.objects.get(id)).filter((x): x is EyesObject => !!x && !x.isArchived);
    }
  }
}

function WidgetBox({ w, first, last, onNavigate }: { w: Widget; first: boolean; last: boolean; onNavigate: (fn: () => void) => void }) {
  const ctx = useSpace();
  const route = useRoute();
  const menu = usePopover();
  const { title, icon, target } = widgetTitle(w, ctx);
  const items = widgetItems(w, ctx);
  const todoCount = useEditTodoGroups().reduce((n, g) => n + g.todos.length, 0);
  const shown = items.slice(0, w.limit);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // A page in the bin: not shown here either (back when it is restored).
  if (w.kind === 'object' && target?.isArchived) return null;

  const openHeader = () => {
    if (w.kind === 'object' && target) onNavigate(() => openObject(target.id));
    if (w.kind === 'type' && w.targetId) onNavigate(() => navigate({ name: 'type', id: w.targetId! }));
  };

  const renderItem = (o: EyesObject, depth: number, seen: Set<string>) => {
    const type = ctx.typeOf(o);
    const children = w.layout === 'tree' ? o.links.map((id) => ctx.objects.get(id)).filter((x): x is EyesObject => !!x && !x.isArchived && !seen.has(x.id)) : [];
    const open = expanded.has(o.id);
    return (
      <div key={`${o.id}-${depth}`}>
        <div className="widget-item" style={{ paddingLeft: 6 + depth * 14 }}>
          {w.layout === 'tree' && (
            <button
              className={`tree-toggle ${open ? 'open' : ''} ${children.length ? '' : 'invisible'}`}
              aria-label={tx('展開')}
              onClick={() => {
                const next = new Set(expanded);
                if (open) next.delete(o.id);
                else next.add(o.id);
                setExpanded(next);
              }}
            >
              <Icon name="chevron" size={12} />
            </button>
          )}
          <button className="widget-link" aria-current={route.name === 'object' && route.id === o.id ? 'page' : undefined} {...openProps(o.id, () => sidebarCovers() && useUI.getState().setSidebar(false))}>
            <ObjIcon obj={o} type={type} size={16} />
            <span className="ellipsis">{displayName(o, type?.layout)}</span>
          </button>
        </div>
        {depth < 3 && children.length > 0 && <Fold open={open}>{() => children.map((c) => renderItem(c, depth + 1, new Set([...seen, o.id])))}</Fold>}
      </div>
    );
  };

  return (
    <section className="widget">
      <div className="widget-head">
        <button className="widget-collapse" aria-label={w.collapsed ? tx('展開') : tx('收合')} onClick={() => void updateWidget(w.id, { collapsed: !w.collapsed })}>
          <span className={`tree-toggle ${w.collapsed ? '' : 'open'}`}>
            <Icon name="chevron" size={12} />
          </span>
        </button>
        <button className="widget-title" onClick={openHeader}>
          <span>{typeof icon === 'string' ? <Emo e={icon} /> : icon}</span> <span className="ellipsis">{title}</span>
        </button>
        <span className="widget-count">{w.kind === 'editTodos' ? todoCount || '' : w.layout === 'link' ? '' : items.length || ''}</span>
        <button className="icon-btn tiny widget-menu" aria-label={tx('小工具選單')} onClick={menu.open}>
          <Icon name="more" size={14} />
        </button>
      </div>
      {w.kind === 'editTodos' && (
        <Fold open={!w.collapsed} className="widget-body">
          <EditTodoList compact onNavigate={onNavigate} />
        </Fold>
      )}
      {w.layout !== 'link' && w.kind !== 'editTodos' && (
        <Fold open={!w.collapsed} className={`widget-body layout-${w.layout}`}>
          {shown.length === 0 && <div className="widget-empty">{w.kind === 'favorites' ? tx('用 ☆ 把物件加入最愛') : tx('沒有物件')}</div>}
          {shown.map((o) => renderItem(o, 0, new Set([w.targetId ?? ''])))}
          {items.length > w.limit && (
            <button className="widget-more" onClick={() => void updateWidget(w.id, { limit: w.limit + 6 })}>
              {tx('顯示更多（')}{items.length - w.limit}{tx('）')}
            </button>
          )}
        </Fold>
      )}
      {menu.anchor && (
        <Popover anchor={menu.anchor} onClose={menu.close} width={210}>
          <MenuList
            onClose={menu.close}
            items={[
              { label: tx('清單'), checked: w.layout === 'list', onClick: () => void updateWidget(w.id, { layout: 'list' }) },
              { label: tx('精簡'), checked: w.layout === 'compact', onClick: () => void updateWidget(w.id, { layout: 'compact' }) },
              { label: tx('樹狀（展開連結）'), checked: w.layout === 'tree', onClick: () => void updateWidget(w.id, { layout: 'tree' }) },
              ...(w.kind === 'object' || w.kind === 'type'
                ? [{ label: tx('只顯示連結'), checked: w.layout === 'link', onClick: () => void updateWidget(w.id, { layout: 'link' }) }]
                : []),
              'sep',
              { label: tx('數量：4'), checked: w.limit === 4, onClick: () => void updateWidget(w.id, { limit: 4 }) },
              { label: tx('數量：6'), checked: w.limit === 6, onClick: () => void updateWidget(w.id, { limit: 6 }) },
              { label: tx('數量：12'), checked: w.limit === 12, onClick: () => void updateWidget(w.id, { limit: 12 }) },
              'sep',
              ...(!first ? [{ label: tx('上移'), icon: '↑', onClick: () => void moveWidget(ctx.space.id, w.id, -1) }] : []),
              ...(!last ? [{ label: tx('下移'), icon: '↓', onClick: () => void moveWidget(ctx.space.id, w.id, 1) }] : []),
              { label: tx('移除小工具'), icon: 'close', danger: true, onClick: () => void removeWidget(w.id) },
            ]}
          />
        </Popover>
      )}
    </section>
  );
}
