import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { SearchBox } from '../SearchBox';
import { useBrowse } from '../../state/browse';
import type { EyesObject, Filter, FilterOp, Relation, RelationValue, RelDate, View } from '../../db/schema';
import {
  addToCollection,
  createObject,
  removeFromCollection,
  setArchived,
  setRelationValue,
  updateObject,
} from '../../db/repo';
import { objectViewStore, type ViewStore } from './viewStore';
import { useTabDrag } from './useTabDrag';
import { Select } from '../Select';
import { createWithTemplate } from '../newObject';
import { importPdfInto } from '../PdfImport';
import { appPrompt } from '../dialogs';
import { setRelationKeys, applyView, getValue, groupObjects, sourceObjects } from '../../lib/query';
import { newId } from '../../lib/id';
import { htmlToText } from '../../lib/sanitize';
import { useSpace } from '../../state/space';
import { openObject } from '../../state/router';
import { useUI } from '../../state/ui';
import { Emo, Icon, MenuIcon, MenuList, ObjIcon, Popover, Tag, Cover, usePopover, type IconName } from '../common';
import { Arrive, Reflow, TabInk, useGradual } from '../motion';
import { openProps } from '../ObjectOpen';
import { openInNewTab } from '../../state/tabs';
import { FORMAT_ICON, IconOnlyKeys, ValueEditor, ValueView } from '../RelationValue';
import { isDone } from '../../lib/tasks';
import { openWordColors } from '../WordColors';
import { tx } from '../../i18n';

/** Opening an object from a view remembers the view's objects, for previous / next on its page. */
const BrowseFrom = createContext<(() => void) | undefined>(undefined);

const VIEW_ICON: Record<View['type'], IconName> = { grid: 'grid', list: 'list', gallery: 'gallery', kanban: 'kanban' };

const OPS: Record<FilterOp, string> = {
  eq: tx('等於'),
  neq: tx('不等於'),
  contains: tx('包含'),
  notContains: tx('不包含'),
  empty: tx('為空'),
  notEmpty: tx('不為空'),
  gt: tx('大於'),
  lt: tx('小於'),
  gte: tx('大於或等於'),
  lte: tx('小於或等於'),
  checked: tx('已勾選'),
  unchecked: tx('未勾選'),
};

const DATE_OPS: Partial<Record<FilterOp, string>> = { eq: tx('是'), neq: tx('不是'), gt: tx('晚於'), gte: tx('晚於或當天'), lt: tx('早於'), lte: tx('早於或當天') };
const opLabel = (op: FilterOp, rel: Relation) => (rel.format === 'date' && DATE_OPS[op]) || OPS[op];

/** Relative dates offered by date filters. */
const REL_DATES: [RelDate | '', string][] = [
  ['', tx('指定日期')],
  ['today', tx('今天')],
  ['yesterday', tx('昨天')],
  ['tomorrow', tx('明天')],
  ['thisWeek', tx('本週')],
  ['lastWeek', tx('上週')],
  ['nextWeek', tx('下週')],
  ['thisMonth', tx('本月')],
  ['lastMonth', tx('上個月')],
  ['nextMonth', tx('下個月')],
  ['thisYear', tx('今年')],
  ['daysAgo', tx('過去幾天')],
  ['daysAhead', tx('未來幾天')],
];

/** Embedded views show this many objects before "show all", unless the view says otherwise. */
const EMBED_LIMIT = 10;

function opsFor(rel: Relation): FilterOp[] {
  switch (rel.format) {
    case 'checkbox':
      return ['checked', 'unchecked'];
    case 'date':
      return ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'empty', 'notEmpty'];
    case 'number':
    case 'progress':
      return ['eq', 'gt', 'gte', 'lt', 'lte', 'empty', 'notEmpty'];
    case 'select':
    case 'tag':
    case 'object':
      return ['eq', 'neq', 'contains', 'empty', 'notEmpty'];
    default:
      return ['contains', 'notContains', 'eq', 'empty', 'notEmpty'];
  }
}

export function SetView({
  obj,
  embedded,
  viewStore,
  toolbarExtra,
}: {
  obj: EyesObject;
  embedded?: boolean;
  /** Where the views live; the set object's own views by default. */
  viewStore?: ViewStore;
  /** Extra buttons at the end of the toolbar. */
  toolbarExtra?: ReactNode;
}) {
  const ctx = useSpace();
  const pickObject = useUI((s) => s.pickObject);
  const store = viewStore ?? objectViewStore(obj);
  const views = store.views;
  const view = views.find((v) => v.id === store.activeViewId) ?? views[0];
  const isCollection = !!obj.items;
  const [q, setQ] = useState('');
  // 顯示全部 stays open for the session, so coming back to the page finds the same rows (and scroll place).
  const expandKey = `eyes-set-expanded:${obj.id}:${view?.id ?? ''}`;
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});
  const expanded = expandedMap[expandKey] ?? sessionStorage.getItem(expandKey) === '1';
  const setExpanded = (v: boolean) => {
    if (v) sessionStorage.setItem(expandKey, '1');
    else sessionStorage.removeItem(expandKey);
    setExpandedMap((m) => ({ ...m, [expandKey]: v }));
  };
  const settings = usePopover();
  const tplPop = usePopover();
  const [settingsTab, setSettingsTab] = useState<'filter' | 'sort' | 'fields' | 'view'>('view');
  const addViewPop = usePopover();
  const sourcePop = usePopover();

  const source = useMemo(() => sourceObjects(obj, ctx.all), [obj, ctx.all]);
  const relevant = useMemo(() => setRelationKeys(views, obj, source, ctx), [views, obj, source, ctx]);
  const viewed = useMemo(() => (view ? applyView(source, view, ctx, isCollection) : []), [source, view, ctx, isCollection]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? viewed.filter((o) => (o.name || '').toLowerCase().includes(s)) : viewed;
  }, [viewed, q]);

  if (!view) return null;
  const columns = view.columns.map((k) => ctx.relations.get(k)).filter((r): r is Relation => !!r);
  // Long views fold after `cap` objects (a page full of an inline set's rows is hard to read past).
  const cap = view.limit ?? (embedded ? EMBED_LIMIT : 0);
  const folded = cap > 0 && !expanded && rows.length > cap;
  const shown = folded ? rows.slice(0, cap) : rows;
  // Changes when the rows go to other places (in a 看板, other columns too).
  const order = view.type === 'kanban' ? rows.map((o) => `${o.id}:${String(o.relations[view.groupBy ?? 'status'])}`).join() : shown.map((o) => o.id).join();
  const newType = newTypeOf(view, obj, ctx.space.id);
  const templates = ctx.all.filter((o) => o.isTemplate && !o.isArchived && o.typeId === newType);

  /** New objects match the view's "equals" filters, so they do not vanish. */
  const asFiltered = () => {
    const relations: Record<string, RelationValue> = {};
    for (const f of view.filters) {
      const rel = ctx.relations.get(f.key);
      if (!rel || rel.readonly || f.value === undefined) continue;
      if (f.op === 'eq') relations[f.key] = rel.format === 'tag' || rel.format === 'object' ? ([] as string[]).concat(f.value as string) : (f.value as RelationValue);
      if (f.op === 'checked') relations[f.key] = true;
    }
    return relations;
  };
  const viewTpl = view.newTemplateId && templates.some((t) => t.id === view.newTemplateId) ? view.newTemplateId : undefined;
  /** `template`: an id, null for blank; left out = the view's template, else the type's default. */
  const newObjectInView = async (preset: Record<string, RelationValue> = {}, template?: string | null) => {
    const typeId = newType;
    const relations = { ...asFiltered(), ...preset };
    const type = ctx.types.get(typeId);
    const created = await createWithTemplate(
      ctx.space.id,
      typeId,
      { relations: { ...(type?.layout === 'todo' ? { done: false } : {}), ...relations } },
      template !== undefined ? template : view.newTemplateId === '' ? null : viewTpl,
    );
    if (!created) return;
    if (isCollection) await addToCollection(obj.id, [created.id]);
    openObject(created.id);
  };

  const setOfNames = (obj.setOf ?? []).map((id) => ctx.types.get(id)?.name).filter(Boolean);
  const tabsRef = useRef<HTMLDivElement>(null);
  const tabDrag = useTabDrag(
    tabsRef,
    views.map((v) => v.id),
    (ids) => store.reorder(ids),
  );

  return (
    <IconOnlyKeys.Provider value={view.iconOnly ?? []}>
    <div className={`set ${embedded ? 'embedded' : ''}`}>
      <div className="set-toolbar">
        <div className="view-tabs" role="tablist" ref={tabsRef} onClickCapture={tabDrag.onClickCapture}>
          {views.map((v) => (
            <button
              key={v.id}
              role="tab"
              data-tab-id={v.id}
              aria-selected={v.id === view.id}
              className={`view-tab ${v.id === view.id ? 'active' : ''}${tabDrag.tabClass(v.id)}`}
              onPointerDown={tabDrag.onPointerDown(v.id)}
              onClick={() => store.setActive(v.id)}
              title={views.length > 1 ? tx('拖曳可調整順序') : undefined}
            >
              <Icon name={VIEW_ICON[v.type]} size={14} /> {v.name}
            </button>
          ))}
          <button className="icon-btn small" aria-label={tx('新增檢視')} onClick={addViewPop.open}>
            <Icon name="plus" size={14} />
          </button>
          <TabInk />
        </div>
        <div className="set-actions">
          {!embedded && (
            <SearchBox className="input search-mini" placeholder={tx('搜尋…')} onSearch={setQ} aria-label={tx('在檢視中搜尋')} />
          )}
          <button
            className={`icon-btn ${view.filters.length ? 'on' : ''}`}
            aria-label={tx('篩選')}
            title={tx('篩選')}
            onClick={(e) => {
              setSettingsTab('filter');
              settings.open(e);
            }}
          >
            <Icon name="filter" />
            {view.filters.length > 0 && <span className="badge">{view.filters.length}</span>}
          </button>
          <button
            className={`icon-btn ${view.sorts.length ? 'on' : ''}`}
            aria-label={tx('排序')}
            title={tx('排序')}
            onClick={(e) => {
              setSettingsTab('sort');
              settings.open(e);
            }}
          >
            <Icon name="sort" />
          </button>
          <button
            className="icon-btn"
            aria-label={tx('檢視設定')}
            title={tx('檢視設定')}
            onClick={(e) => {
              setSettingsTab('view');
              settings.open(e);
            }}
          >
            <Icon name="settings" />
          </button>
          {toolbarExtra}
          {isCollection ? (
            <button
              className="btn small"
              onClick={() => pickObject(tx('加入收藏集'), (id) => void addToCollection(obj.id, [id]))}
            >
              <Icon name="link" size={14} /> {tx('加入')}
            </button>
          ) : null}
          <span className="split-btn">
            <button className="btn primary small" onClick={() => void newObjectInView()}>
              <Icon name="plus" size={14} /> {tx('新增')}
            </button>
            <button className="btn primary small split-more" aria-label={tx('選擇範本')} title={tx('選擇範本')} onClick={tplPop.open}>
              <Icon name="down" size={12} />
            </button>
          </span>
        </div>
      </div>

      {!embedded && !isCollection && (
        <div className="set-source">
          <span className="muted">{tx('來源：')}</span>
          <button className="chip" onClick={sourcePop.open}>
            {setOfNames.length ? setOfNames.join(tx('、')) : tx('所有物件')} <Icon name="down" size={12} />
          </button>
          <span className="muted">· {rows.length} {tx('個物件')}</span>
        </div>
      )}
      {!embedded && isCollection && <div className="set-source muted">{rows.length} {tx('個物件 · 手動排序')}</div>}

      {rows.length === 0 && view.type !== 'kanban' ? (
        <div className="set-empty">
          <p>{tx('這個檢視沒有物件。')}</p>
          <button className="btn" onClick={() => void newObjectInView()}>
            <Icon name="plus" /> {tx('建立物件')}
          </button>
        </div>
      ) : (
        <BrowseFrom.Provider value={() => useBrowse.getState().set({ ids: rows.map((o) => o.id), title: obj.name, setId: obj.id, views, viewId: view.id })}>
        <Arrive className="view-body" key={view.id}>
          <Reflow order={order}>
          {view.type === 'grid' && <GridView whole={!!embedded} rows={shown} columns={columns} view={view} obj={obj} store={store} />}
          {view.type === 'list' && <ListView whole={!!embedded} rows={shown} columns={columns} obj={obj} />}
          {view.type === 'gallery' && <GalleryView whole={!!embedded} rows={shown} columns={columns} view={view} obj={obj} />}
          {view.type === 'kanban' && <KanbanView rows={rows} columns={columns} view={view} obj={obj} onCreate={newObjectInView} cap={expanded ? 0 : cap} />}
          {view.type !== 'kanban' && cap > 0 && rows.length > cap && (
            <button className="btn ghost full show-more" onClick={() => setExpanded(!expanded)}>
              {folded ? tx('顯示全部（還有 {0} 個）', rows.length - cap) : tx('收合')}
            </button>
          )}
          {view.type === 'kanban' && cap > 0 && rows.length > cap && (
            <button className="btn ghost full show-more" onClick={() => setExpanded(!expanded)}>
              {expanded ? tx('收合') : tx('每欄顯示全部')}
            </button>
          )}
          </Reflow>
        </Arrive>
        </BrowseFrom.Provider>
      )}

      {tplPop.anchor && (
        <Popover anchor={tplPop.anchor} onClose={tplPop.close} width={260}>
          <MenuList
            onClose={tplPop.close}
            items={[
              ...templates.map((t) => ({
                label: t.name || tx('未命名範本'),
                icon: t.icon || '📄',
                hint: t.id === view.newTemplateId ? tx('此檢視預設') : !view.newTemplateId && t.relations.__defaultTemplate === true ? tx('預設') : undefined,
                onClick: () => void newObjectInView({}, t.id),
              })),
              { label: tx('空白'), icon: '▫️', onClick: () => void newObjectInView({}, null) },
              'sep' as const,
              {
                label: tx('從 PDF 匯入條目…'),
                icon: '📥',
                onClick: () =>
                  void importPdfInto({
                    name: obj.name || tx('未命名'),
                    collectionId: isCollection ? obj.id : undefined,
                    existing: source.map((o) => o.name),
                    typeId: newType,
                    templateId: view.newTemplateId === '' ? null : (viewTpl ?? templates.find((t) => t.relations.__defaultTemplate === true)?.id ?? templates[0]?.id ?? null),
                    relations: asFiltered(),
                  }),
              },
              {
                label: tx('管理範本…'),
                icon: 'template' as const,
                onClick: () => {
                  setSettingsTab('view');
                  settings.openAt(tplPop.anchor!);
                },
              },
            ]}
          />
        </Popover>
      )}

      {addViewPop.anchor && (
        <Popover anchor={addViewPop.anchor} onClose={addViewPop.close} width={200}>
          <MenuList
            onClose={addViewPop.close}
            items={(['grid', 'list', 'gallery', 'kanban'] as const).map((t) => ({
              label: { grid: tx('表格'), list: tx('清單'), gallery: tx('圖庫'), kanban: tx('看板') }[t],
              icon: VIEW_ICON[t],
              onClick: () => store.add(t),
            }))}
          />
        </Popover>
      )}
      {sourcePop.anchor && (
        <Popover anchor={sourcePop.anchor} onClose={sourcePop.close} width={260}>
          <div className="menu">
            <div className="menu-header">{tx('顯示這些類型的物件')}</div>
            {ctx.typeList
              .filter((t) => t.layout !== 'set' && t.layout !== 'collection')
              .map((t) => {
                const on = (obj.setOf ?? []).includes(t.id);
                return (
                  <button
                    key={t.id}
                    className="menu-item"
                    onClick={() =>
                      void updateObject(obj.id, { setOf: on ? (obj.setOf ?? []).filter((x) => x !== t.id) : [...(obj.setOf ?? []), t.id] })
                    }
                  >
                    <span className="menu-emoji"><Emo e={t.icon} /></span>
                    <span className="grow">{t.name}</span>
                    {on && <Icon name="check" />}
                  </button>
                );
              })}
          </div>
        </Popover>
      )}
      {settings.anchor && (
        <Popover anchor={settings.anchor} onClose={settings.close} width={360}>
          <ViewSettings store={store} view={view} relevant={relevant} tab={settingsTab} setTab={setSettingsTab} onClose={settings.close} obj={obj} embedded={!!embedded} />
        </Popover>
      )}
    </div>
    </IconOnlyKeys.Provider>
  );
}

// ---------------------------------------------------------------- settings

/** The type of objects made with this view's 新增. */
function newTypeOf(view: View, obj: EyesObject, spaceId: string): string {
  if (view.newTypeId) return view.newTypeId;
  const of = obj.setOf ?? [];
  return of.length === 1 ? of[0] : `${spaceId}:type:page`;
}

function ViewSettings({
  store,
  view,
  relevant,
  tab,
  setTab,
  onClose,
  obj,
  embedded,
}: {
  obj: EyesObject;
  embedded: boolean;
  store: ViewStore;
  view: View;
  /** The relations this set uses; pickers list these unless "show all" is on. */
  relevant: Set<string>;
  tab: 'filter' | 'sort' | 'fields' | 'view';
  setTab: (t: 'filter' | 'sort' | 'fields' | 'view') => void;
  onClose: () => void;
}) {
  const ctx = useSpace();
  const patch = (p: Partial<View>) => store.update(view.id, p);
  const [showAll, setShowAll] = useState(false);
  const all = ctx.relationList.filter((r) => !r.key.startsWith('__') && r.key !== 'backlinks' && r.key !== 'links');
  const own = all.filter((r) => relevant.has(r.key));
  const usable = showAll ? all : own;
  const more = all.length > own.length ? { label: showAll ? tx('只顯示此集合的屬性') : tx('顯示所有屬性（{0}）', all.length), onClick: () => setShowAll(!showAll) } : undefined;
  const groupable = usable.filter((r) => ['select', 'tag', 'checkbox'].includes(r.format));
  const relOption = (r: Relation) => ({ value: r.key, label: r.name, icon: <span className="rel-icon">{FORMAT_ICON[r.format]}</span> });

  return (
    <div className="view-settings">
      <div className="seg">
        {(
          [
            ['view', tx('檢視')],
            ['fields', tx('欄位')],
            ['filter', tx('篩選')],
            ['sort', tx('排序')],
          ] as const
        ).map(([k, label]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
        <TabInk />
      </div>

      {tab === 'view' && (
        <div className="vs-body">
          <label className="field">
            <span>{tx('名稱')}</span>
            <input className="input" defaultValue={view.name} onBlur={(e) => e.target.value.trim() && patch({ name: e.target.value.trim() })} />
          </label>
          <div className="field">
            <span>{tx('版面')}</span>
            <div className="seg small">
              {(['grid', 'list', 'gallery', 'kanban'] as const).map((t) => (
                <button key={t} className={view.type === t ? 'on' : ''} onClick={() => patch({ type: t, groupBy: t === 'kanban' ? view.groupBy ?? groupable[0]?.key : view.groupBy })}>
                  <Icon name={VIEW_ICON[t]} size={14} />
                </button>
              ))}
            </div>
          </div>
          {view.type === 'kanban' && (
            <label className="field">
              <span>{tx('分組依據')}</span>
              <Select ariaLabel={tx('分組依據')} value={view.groupBy} options={groupable.map(relOption)} onChange={(k) => patch({ groupBy: k })} footer={more} />
            </label>
          )}
          {view.type === 'gallery' && (
            <label className="check-line">
              <input type="checkbox" checked={view.showCover !== false} onChange={(e) => patch({ showCover: e.target.checked })} /> {tx('顯示封面')}
            </label>
          )}
          <label className="field">
            <span>{tx('顯示上限')}</span>
            <span className="row gap">
              <input
                key={`${view.id}-${view.limit}`}
                className="input limit-input"
                type="number"
                min={0}
                inputMode="numeric"
                aria-label={tx('顯示上限')}
                defaultValue={view.limit ?? (embedded ? EMBED_LIMIT : 0)}
                onBlur={(e) => {
                  const n = Math.max(0, Math.round(Number(e.target.value) || 0));
                  if (n !== view.limit) patch({ limit: n });
                }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
              <span className="muted small">{tx('超過這個數目就折疊；0 = 全部顯示')}</span>
            </span>
          </label>
          <NewObjectSettings view={view} obj={obj} patch={patch} onClose={onClose} />
          <button
            className="menu-item"
            onClick={() => {
              onClose();
              openWordColors({ set: obj.id });
            }}
          >
            <MenuIcon icon="🎨" />
            <span className="grow">{tx('變色文字…')}</span>
            {obj.wordColors && <span className="hint">{Object.keys(obj.wordColors).length}</span>}
          </button>
          {store.views.length > 1 && (
            <button
              className="menu-item danger"
              onClick={() => {
                onClose();
                store.remove(view.id);
              }}
            >
              <Icon name="bin" /> {tx('刪除此檢視')}
            </button>
          )}
        </div>
      )}

      {tab === 'fields' && (
        <div className="vs-body menu">
          {usable
            .filter((r) => r.key !== 'name' || view.columns.includes(r.key))
            .map((r) => {
              const on = view.columns.includes(r.key);
              const i = view.columns.indexOf(r.key);
              return (
                <div key={r.key} className="field-row">
                  <label className="check-line grow">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => patch({ columns: on ? view.columns.filter((k) => k !== r.key) : [...view.columns, r.key] })}
                    />
                    <span className="rel-icon">{FORMAT_ICON[r.format]}</span> {r.name}
                  </label>
                  {on && (r.format === 'tag' || r.format === 'select') && (
                    <button
                      className={`chip small icon-only-toggle ${view.iconOnly?.includes(r.key) ? 'on' : ''}`}
                      aria-pressed={!!view.iconOnly?.includes(r.key)}
                      aria-label={tx('{0} 只顯示圖示', r.name)}
                      title={tx('只顯示選項的圖示，不顯示文字（沒有圖示的選項仍顯示文字）')}
                      onClick={() => {
                        const cur = view.iconOnly ?? [];
                        patch({ iconOnly: cur.includes(r.key) ? cur.filter((k) => k !== r.key) : [...cur, r.key] });
                      }}
                    >
                      {tx('只顯示圖示')}
                    </button>
                  )}
                  {on && i > 0 && (
                    <button
                      className="icon-btn tiny"
                      aria-label={tx('往前')}
                      onClick={() => {
                        const c = [...view.columns];
                        [c[i - 1], c[i]] = [c[i], c[i - 1]];
                        patch({ columns: c });
                      }}
                    >
                      ↑
                    </button>
                  )}
                </div>
              );
            })}
          {more && (
            <button className="menu-item muted" onClick={more.onClick}>
              {more.label}
            </button>
          )}
        </div>
      )}

      {tab === 'filter' && (
        <div className="vs-body">
          {view.filters.length === 0 && <div className="menu-empty">{tx('尚無篩選條件')}</div>}
          {view.filters.map((f) => (
            <FilterRow
              key={f.id}
              f={f}
              usable={usable}
              all={all}
              more={more}
              onChange={(nf) => patch({ filters: view.filters.map((x) => (x.id === f.id ? nf : x)) })}
              onRemove={() => patch({ filters: view.filters.filter((x) => x.id !== f.id) })}
            />
          ))}
          <button
            className="btn ghost full"
            onClick={() => {
              const rel = ctx.relations.get('name')!;
              patch({ filters: [...view.filters, { id: newId('f'), key: rel.key, op: 'contains', value: '' }] });
            }}
          >
            <Icon name="plus" /> {tx('新增篩選')}
          </button>
        </div>
      )}

      {tab === 'sort' && (
        <div className="vs-body">
          {view.sorts.length === 0 && <div className="menu-empty">{tx('尚無排序（收藏集依手動順序）')}</div>}
          {view.sorts.map((s, i) => (
            <div key={i} className="filter-row">
              <Select
                ariaLabel={tx('排序依據')}
                value={s.key}
                options={withCurrent(usable, all, s.key).map(relOption)}
                footer={more}
                onChange={(k) => patch({ sorts: view.sorts.map((x, j) => (j === i ? { ...x, key: k } : x)) })}
              />
              <Select
                ariaLabel={tx('排序方向')}
                value={s.dir}
                options={[
                  { value: 'asc', label: tx('遞增') },
                  { value: 'desc', label: tx('遞減') },
                ]}
                onChange={(d) => patch({ sorts: view.sorts.map((x, j) => (j === i ? { ...x, dir: d } : x)) })}
              />
              <button className="icon-btn tiny" aria-label={tx('移除排序')} onClick={() => patch({ sorts: view.sorts.filter((_, j) => j !== i) })}>
                <Icon name="close" size={12} />
              </button>
            </div>
          ))}
          <button className="btn ghost full" onClick={() => patch({ sorts: [...view.sorts, { key: 'name', dir: 'asc' }] })}>
            <Icon name="plus" /> {tx('新增排序')}
          </button>
        </div>
      )}
    </div>
  );
}

/** What 新增 makes: the type and the template, and the templates themselves (open to edit, or add one). */
function NewObjectSettings({ view, obj, patch, onClose }: { view: View; obj: EyesObject; patch: (p: Partial<View>) => void; onClose: () => void }) {
  const ctx = useSpace();
  const typeId = newTypeOf(view, obj, ctx.space.id);
  const type = ctx.types.get(typeId);
  const templates = ctx.all.filter((o) => o.isTemplate && !o.isArchived && o.typeId === typeId);
  const tplValue = view.newTemplateId === '' ? '__blank' : view.newTemplateId && templates.some((t) => t.id === view.newTemplateId) ? view.newTemplateId : '__default';
  return (
    <div className="new-obj-settings">
      <label className="field">
        <span>{tx('新物件類型')}</span>
        <Select
          ariaLabel={tx('新物件類型')}
          value={typeId}
          options={ctx.typeList.filter((t) => t.layout !== 'set' && t.layout !== 'collection').map((t) => ({ value: t.id, label: t.name, icon: <span className="menu-emoji">{t.icon}</span> }))}
          onChange={(id) => patch({ newTypeId: id, newTemplateId: undefined })}
        />
      </label>
      <label className="field">
        <span>{tx('新物件範本')}</span>
        <Select
          ariaLabel={tx('新物件範本')}
          value={tplValue}
          options={[
            { value: '__default', label: tx('類型的預設範本') },
            ...templates.map((t) => ({ value: t.id, label: t.name || tx('未命名範本'), icon: <span className="menu-emoji">{t.icon || '📄'}</span> })),
            { value: '__blank', label: tx('空白') },
          ]}
          onChange={(v) => patch({ newTemplateId: v === '__default' ? undefined : v === '__blank' ? '' : v })}
        />
      </label>
      <div className="field">
        <span>{type?.name ?? ''}{tx('範本')}</span>
        <div className="tpl-list">
          {templates.map((t) => (
            <button
              key={t.id}
              className="menu-item"
              onClick={() => {
                onClose();
                openObject(t.id);
              }}
            >
              <span className="menu-emoji"><Emo e={t.icon || '📄'} /></span>
              <span className="grow ellipsis">{t.name || tx('未命名範本')}</span>
              <span className="hint">{tx('編輯')}</span>
            </button>
          ))}
          <button
            className="menu-item muted"
            onClick={async () => {
              if (!type) return;
              const name = await appPrompt(tx('範本名稱'), tx('{0}範本', type.name), { ok: tx('建立') });
              if (name === null) return;
              const t = await createObject(ctx.space.id, type.id, { isTemplate: true, name: name.trim() || tx('{0}範本', type.name) });
              onClose();
              openObject(t.id);
            }}
          >
            <Icon name="plus" /> {tx('新增範本')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** The picker's relations, plus the one already chosen (even when it is not among them). */
function withCurrent(usable: Relation[], all: Relation[], key: string): Relation[] {
  if (usable.some((r) => r.key === key)) return usable;
  const cur = all.find((r) => r.key === key);
  return cur ? [cur, ...usable] : usable;
}

function isoDay(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function FilterRow({
  f,
  usable,
  all,
  more,
  onChange,
  onRemove,
}: {
  f: Filter;
  usable: Relation[];
  all: Relation[];
  more?: { label: string; onClick: () => void };
  onChange: (f: Filter) => void;
  onRemove: () => void;
}) {
  const choices = withCurrent(usable, all, f.key);
  const rel = choices.find((r) => r.key === f.key) ?? choices[0];
  const ops = opsFor(rel);
  const needsValue = !['empty', 'notEmpty', 'checked', 'unchecked'].includes(f.op);
  return (
    <div className="filter-row">
      <Select
        ariaLabel={tx('篩選屬性')}
        value={f.key}
        footer={more}
        options={choices.map((r) => ({ value: r.key, label: r.name, icon: <span className="rel-icon">{FORMAT_ICON[r.format]}</span> }))}
        onChange={(k) => {
          const r = choices.find((x) => x.key === k)!;
          onChange({ ...f, key: r.key, op: opsFor(r)[0], value: undefined });
        }}
      />
      <Select ariaLabel={tx('條件')} value={f.op} options={ops.map((o) => ({ value: o, label: opLabel(o, rel) }))} onChange={(op) => onChange({ ...f, op })} />
      {needsValue &&
        (rel.format === 'select' || rel.format === 'tag' ? (
          <Select
            ariaLabel={tx('值')}
            value={Array.isArray(f.value) ? String(f.value[0] ?? '') : String(f.value ?? '')}
            options={[{ value: '', label: '—' }, ...rel.options.map((o) => ({ value: o.id, label: o.label, icon: <span className={`tag-dot c-${o.color}`} /> }))]}
            onChange={(v) => onChange({ ...f, value: v || undefined })}
          />
        ) : rel.format === 'date' ? (
          <>
            <Select
              ariaLabel={tx('日期')}
              value={f.date ?? ''}
              options={REL_DATES.map(([v, label]) => ({ value: v, label }))}
              onChange={(v) => {
                const { date: _d, value: _v, ...rest } = f;
                onChange(v ? { ...rest, date: v as RelDate, ...(v === 'daysAgo' || v === 'daysAhead' ? { value: 7 } : {}) } : rest);
              }}
            />
            {!f.date && (
              <input
                className="input"
                type="date"
                aria-label={tx('指定日期')}
                value={typeof f.value === 'number' ? isoDay(f.value) : ''}
                onChange={(e) => {
                  const [y, m, d] = e.target.value.split('-').map(Number);
                  onChange({ ...f, value: e.target.value ? new Date(y, m - 1, d, 12).getTime() : undefined });
                }}
              />
            )}
            {(f.date === 'daysAgo' || f.date === 'daysAhead') && (
              <input
                className="input days-input"
                type="number"
                min={1}
                inputMode="numeric"
                aria-label={tx('天數')}
                defaultValue={Number(f.value) || 7}
                onBlur={(e) => onChange({ ...f, value: Math.max(1, Math.round(Number(e.target.value) || 1)) })}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
            )}
          </>
        ) : (
          <input
            className="input"
            placeholder={tx('值')}
            type={rel.format === 'number' || rel.format === 'progress' ? 'number' : 'text'}
            defaultValue={f.value == null ? '' : String(f.value)}
            onBlur={(e) => onChange({ ...f, value: rel.format === 'number' || rel.format === 'progress' ? Number(e.target.value) : e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        ))}
      <button className="icon-btn tiny" aria-label={tx('移除篩選')} onClick={onRemove}>
        <Icon name="close" size={12} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- row menu

function RowMenu({ o, container }: { o: EyesObject; container: EyesObject }) {
  const pop = usePopover();
  return (
    <>
      <button
        className="icon-btn tiny row-menu"
        aria-label={tx('物件選單')}
        onClick={(e) => {
          e.stopPropagation();
          pop.open(e);
        }}
      >
        <Icon name="more" size={14} />
      </button>
      {pop.anchor && (
        <Popover anchor={pop.anchor} onClose={pop.close} width={200}>
          <MenuList
            onClose={pop.close}
            items={[
              { label: tx('開啟'), icon: 'forward', onClick: () => openObject(o.id) },
              { label: tx('在新分頁開啟'), icon: 'tabs', onClick: () => openInNewTab(o.id, container.id) },
              { label: o.isFavorite ? tx('取消最愛') : tx('加入最愛'), icon: 'star', onClick: () => void updateObject(o.id, { isFavorite: !o.isFavorite }) },
              ...(container.items
                ? [{ label: tx('從收藏集移除'), icon: 'close' as const, onClick: () => void removeFromCollection(container.id, [o.id]) }]
                : []),
              'sep',
              { label: tx('移到垃圾桶'), icon: 'bin', danger: true, onClick: () => void setArchived([o.id], true) },
            ]}
          />
        </Popover>
      )}
    </>
  );
}

function NameCell({ o, container }: { o: EyesObject; container?: string }) {
  const ctx = useSpace();
  const browse = useContext(BrowseFrom);
  const type = ctx.typeOf(o);
  return (
    <button className="name-cell" {...openProps(o.id, browse, container)}>
      {type?.layout === 'todo' && !o.icon ? (
        <span
          className={`checkbox ${isDone(o) ? 'on' : ''}`}
          role="checkbox"
          aria-checked={!!isDone(o)}
          onClick={(e) => {
            e.stopPropagation();
            void setRelationValue(o.id, 'done', !isDone(o));
          }}
        >
          {isDone(o) ? <Icon name="check" size={12} /> : null}
        </span>
      ) : (
        <ObjIcon obj={o} type={type} />
      )}
      <span className={`ellipsis ${type?.layout === 'todo' && isDone(o) ? 'struck' : ''}`}>{displayName(o, type?.layout)}</span>
    </button>
  );
}

export function displayName(o: EyesObject, layout?: string): string {
  if (o.name) return o.name;
  if (layout === 'note') {
    const first = o.blocks.map((b) => htmlToText(b.text)).find((t) => t.trim());
    if (first) return first.slice(0, 80);
  }
  return tx('未命名');
}

// ---------------------------------------------------------------- grid

function GridView({ rows: all, whole, columns, view, obj, store }: { rows: EyesObject[]; whole: boolean; columns: Relation[]; view: View; obj: EyesObject; store: ViewStore }) {
  const rows = useGradual(all, whole);
  const toggleSort = (key: string) => {
    const cur = view.sorts[0];
    const dir = cur?.key === key && cur.dir === 'asc' ? 'desc' : 'asc';
    store.update(view.id, { sorts: [{ key, dir }] });
  };
  return (
    <div className="grid-scroll">
      <table className="grid">
        <thead>
          <tr>
            <th className="col-name" onClick={() => toggleSort('name')}>
              <span className="rel-icon">Aa</span> {tx('名稱')} {view.sorts[0]?.key === 'name' ? (view.sorts[0].dir === 'asc' ? '↑' : '↓') : ''}
            </th>
            {columns.map((c) => (
              <th key={c.key} onClick={() => toggleSort(c.key)}>
                <span className="rel-icon">{FORMAT_ICON[c.format]}</span> {c.name}{' '}
                {view.sorts[0]?.key === c.key ? (view.sorts[0].dir === 'asc' ? '↑' : '↓') : ''}
              </th>
            ))}
            <th className="col-menu" />
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id} data-row={o.id}>
              <td className="col-name">
                <NameCell o={o} container={obj.id} />
              </td>
              {columns.map((c) => (
                <td key={c.key}>
                  <ValueEditor obj={o} rel={c} placeholder="" cell />
                </td>
              ))}
              <td className="col-menu">
                <RowMenu o={o} container={obj} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- list

function ListView({ rows: all, whole, columns, obj }: { rows: EyesObject[]; whole: boolean; columns: Relation[]; obj: EyesObject }) {
  const rows = useGradual(all, whole);
  return (
    <div className="list-view">
      {rows.map((o) => (
        <div key={o.id} data-row={o.id} className="list-row">
          <NameCell o={o} container={obj.id} />
          <div className="list-fields">
            {columns.map((c) => (
              <span key={c.key} className="list-field">
                <ValueView obj={o} rel={c} />
              </span>
            ))}
          </div>
          <RowMenu o={o} container={obj} />
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- gallery

function GalleryView({ rows: all, whole, columns, view, obj }: { rows: EyesObject[]; whole: boolean; columns: Relation[]; view: View; obj: EyesObject }) {
  const rows = useGradual(all, whole);
  const ctx = useSpace();
  const browse = useContext(BrowseFrom);
  return (
    <div className="gallery">
      {rows.map((o) => {
        const type = ctx.typeOf(o);
        // (Only as much of the text as is shown, and only where no cover is.)
        let preview = '';
        if (view.showCover !== false && !o.cover)
          for (const b of o.blocks) {
            const text = htmlToText(b.text);
            if (text) preview += (preview ? ' ' : '') + text;
            if (preview.length >= 140) break;
          }
        preview = preview.slice(0, 140);
        return (
          <button key={o.id} data-row={o.id} className="card" {...openProps(o.id, browse, obj.id)}>
            {view.showCover !== false && (
              <Cover className="card-cover" cover={o.cover}>
                {!o.cover && <span className="card-cover-text">{preview}</span>}
              </Cover>
            )}
            <div className="card-body">
              <div className="card-title">
                <ObjIcon obj={o} type={type} /> <span className="ellipsis">{displayName(o, type?.layout)}</span>
              </div>
              {columns.map((c) => (
                <div key={c.key} className="card-field">
                  <ValueView obj={o} rel={c} />
                </div>
              ))}
            </div>
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- kanban

function KanbanView({
  rows,
  columns,
  view,
  obj,
  onCreate,
  cap,
}: {
  rows: EyesObject[];
  columns: Relation[];
  view: View;
  obj: EyesObject;
  onCreate: (preset: Record<string, RelationValue>) => void;
  /** Show at most this many cards per column (0 = all). */
  cap: number;
}) {
  const ctx = useSpace();
  const browse = useContext(BrowseFrom);
  const key = view.groupBy ?? 'status';
  const rel = ctx.relations.get(key);
  const groups = groupObjects(rows, key, ctx);
  const [drag, setDrag] = useState<{ id: string; from: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const valueFor = (groupId: string, o?: EyesObject): RelationValue => {
    if (!rel) return null;
    if (rel.format === 'checkbox') return groupId === 'true';
    if (rel.format === 'tag') {
      const cur = o ? getValue(o, key, ctx) : [];
      const list = (Array.isArray(cur) ? cur : []).filter((x) => x !== drag?.from);
      return groupId ? [...new Set([...list, groupId])] : list;
    }
    return groupId || null;
  };

  const drop = (groupId: string) => {
    if (!drag || drag.from === groupId) return;
    const o = ctx.objects.get(drag.id);
    void setRelationValue(drag.id, key, valueFor(groupId, o));
    setDrag(null);
    setOver(null);
  };

  return (
    <div className="kanban">
      {groups.map((g) => (
        <div
          key={g.id}
          className={`kanban-col ${over === g.id ? 'over' : ''} ${g.id === '' && !g.objects.length ? 'empty-none' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(g.id);
          }}
          onDragLeave={() => setOver((x) => (x === g.id ? null : x))}
          onDrop={() => drop(g.id)}
        >
          <div className="kanban-head">
            {g.color ? <Tag label={g.label} color={g.color} icon={g.icon} /> : <span className="muted">{g.label}</span>}
            <span className="count">{g.objects.length}</span>
          </div>
          <div className="kanban-cards">
            {(cap > 0 ? g.objects.slice(0, cap) : g.objects).map((o) => {
              const type = ctx.typeOf(o);
              return (
                <div
                  key={o.id}
                  data-row={o.id}
                  className="kanban-card"
                  draggable
                  onDragStart={() => setDrag({ id: o.id, from: g.id })}
                  onDragEnd={() => {
                    setDrag(null);
                    setOver(null);
                  }}
                  {...openProps(o.id, browse, obj.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    browse?.();
                    openObject(o.id, e.currentTarget);
                  }}
                >
                  <div className="card-title">
                    <NameCell o={o} container={obj.id} />
                    <RowMenu o={o} container={obj} />
                  </div>
                  {columns
                    .filter((c) => c.key !== key)
                    .map((c) => (
                      <div key={c.key} className="card-field" onClick={(e) => e.stopPropagation()}>
                        <ValueView obj={o} rel={c} />
                      </div>
                    ))}
                  {type?.layout === 'note' && <div className="muted small">{displayName(o, 'note')}</div>}
                </div>
              );
            })}
            {cap > 0 && g.objects.length > cap && <div className="muted small kanban-more">{tx('還有')} {g.objects.length - cap} {tx('個')}</div>}
            <button className="kanban-add" onClick={() => onCreate(rel ? { [key]: valueFor(g.id) } : {})}>
              <Icon name="plus" size={14} /> {tx('新增')}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
