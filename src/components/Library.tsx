import { useState } from 'react';
import type { Layout, Relation, RelationFormat } from '../db/schema';
import { createObject, createRelation, createType, deleteRelation, deleteType, setAsDefaultTemplate, updateRelation, updateType } from '../db/repo';
import { useSpace } from '../state/space';
import { navigate, openObject } from '../state/router';
import { Select } from './Select';
import { Emo, EmojiPicker, Icon, ObjIcon, Popover, relativeTime, usePopover } from './common';
import { FORMAT_ICON, FORMAT_LABEL, ProgressRangeEditor, ValueEditor } from './RelationValue';
import { RelationPicker } from './RelationsPanel';
import { RelationEditor } from './RelationEditor';
import { TopBar } from './TopBar';
import { displayName } from './sets/SetView';
import { appConfirm } from './dialogs';
import { Arrive, TabInk } from './motion';
import { createWithTemplate } from './newObject';
import { tx } from '../i18n';

const LAYOUT_LABEL: Record<Layout, string> = {
  basic: tx('基本（標題 + 內容）'),
  note: tx('筆記（無標題）'),
  todo: tx('待辦（勾選框）'),
  profile: tx('人物（圓形頭像）'),
  set: tx('集合查詢'),
  collection: tx('收藏集'),
  map: tx('地圖'),
};

export function Library({ tab }: { tab: 'types' | 'relations' }) {
  const space = useSpace();
  const [newRel, setNewRel] = useState<{ name: string; format: RelationFormat } | null>(null);
  const counts = new Map<string, number>();
  for (const o of space.all) if (!o.isArchived && !o.isTemplate) counts.set(o.typeId, (counts.get(o.typeId) ?? 0) + 1);
  const relUse = (key: string) => space.typeList.filter((t) => t.relationKeys.includes(key)).length;
  // 屬性 tab: search, format and type filters (a big import has hundreds of properties).
  const [relQ, setRelQ] = useState('');
  const [relFormat, setRelFormat] = useState<RelationFormat | ''>('');
  const [relType, setRelType] = useState('');
  const userRels = space.relationList
    .filter((r) => !r.key.startsWith('__'))
    .sort((a, b) => Number(!!a.readonly) - Number(!!b.readonly) || a.name.localeCompare(b.name, 'zh-Hant'));
  const formatCount = new Map<RelationFormat, number>();
  for (const r of userRels) formatCount.set(r.format, (formatCount.get(r.format) ?? 0) + 1);
  const typeKeys = relType && relType !== '__none' ? new Set(space.types.get(relType)?.relationKeys ?? []) : null;
  const shownRels = userRels.filter(
    (r) =>
      (!relFormat || r.format === relFormat) &&
      (!relQ.trim() || r.name.toLowerCase().includes(relQ.trim().toLowerCase())) &&
      (!relType || (relType === '__none' ? !r.readonly && relUse(r.key) === 0 : typeKeys!.has(r.key))),
  );

  return (
    <div className="main">
      <TopBar title={tx('資料庫')} />
      <div className="page-scroll">
        <div className="page-inner">
          <h1 className="page-title">{tx('資料庫')}</h1>
          <div className="seg big">
            <button className={tab === 'types' ? 'on' : ''} onClick={() => navigate({ name: 'library', tab: 'types' }, true)}>
              {tx('類型')}
            </button>
            <button className={tab === 'relations' ? 'on' : ''} onClick={() => navigate({ name: 'library', tab: 'relations' }, true)}>
              {tx('屬性')}
            </button>
            <TabInk />
          </div>

          {tab === 'types' && (
            <Arrive className="type-grid">
              {space.typeList.map((t) => (
                <button key={t.id} className="type-card" onClick={() => navigate({ name: 'type', id: t.id })}>
                  <span className="type-icon"><Emo e={t.icon} /></span>
                  <span className="type-name">{t.name}</span>
                  <span className="muted small">
                    {counts.get(t.id) ?? 0} {tx('個物件 ·')} {t.system ? tx('內建') : tx('自訂')}
                  </span>
                </button>
              ))}
              <button
                className="type-card add"
                onClick={async () => {
                  const t = await createType(space.space.id, { name: tx('新類型') });
                  navigate({ name: 'type', id: t.id });
                }}
              >
                <Icon name="plus" size={22} />
                <span>{tx('新增類型')}</span>
              </button>
            </Arrive>
          )}

          {tab === 'relations' && (
            <div className="rel-table">
              <div className="rel-filters">
                <input className="input" placeholder={tx('搜尋屬性…')} aria-label={tx('搜尋屬性')} value={relQ} onChange={(e) => setRelQ(e.target.value)} />
                <Select
                  ariaLabel={tx('用在類型')}
                  value={relType}
                  options={[
                    { value: '', label: tx('所有類型') },
                    { value: '__none', label: tx('沒有類型使用') },
                    ...space.typeList.map((t) => ({ value: t.id, label: t.name, icon: <span className="menu-emoji">{t.icon}</span> })),
                  ]}
                  onChange={setRelType}
                />
              </div>
              <div className="rel-format-chips" role="group" aria-label={tx('依格式篩選')}>
                {(['', ...(Object.keys(FORMAT_LABEL) as RelationFormat[])] as (RelationFormat | '')[])
                  .filter((f) => !f || formatCount.get(f))
                  .map((f) => (
                    <button key={f || 'all'} className={`chip ${relFormat === f ? 'on' : ''}`} aria-pressed={relFormat === f} onClick={() => setRelFormat(f)}>
                      {f ? (
                        <>
                          <span className="rel-icon">{FORMAT_ICON[f]}</span> {FORMAT_LABEL[f]}
                        </>
                      ) : (
                        tx('全部')
                      )}{' '}
                      <span className="muted small">{f ? formatCount.get(f) : userRels.length}</span>
                    </button>
                  ))}
              </div>
              {shownRels.length === 0 && <div className="menu-empty">{tx('沒有符合的屬性')}</div>}
              {shownRels.map((r) => (
                  <RelationRow key={r.id} rel={r} uses={relUse(r.key)} />
                ))}
              {newRel ? (
                <div className="rel-table-row">
                  <input
                    className="input grow"
                    autoFocus
                    placeholder={tx('屬性名稱')}
                    value={newRel.name}
                    onChange={(e) => setNewRel({ ...newRel, name: e.target.value })}
                  />
                  <Select
                    ariaLabel={tx('屬性格式')}
                    value={newRel.format}
                    options={(Object.keys(FORMAT_LABEL) as RelationFormat[]).map((f) => ({ value: f, label: FORMAT_LABEL[f], icon: <span className="rel-icon">{FORMAT_ICON[f]}</span> }))}
                    onChange={(f) => setNewRel({ ...newRel, format: f })}
                  />
                  <button
                    className="btn primary small"
                    disabled={!newRel.name.trim()}
                    onClick={async () => {
                      await createRelation(space.space.id, newRel.name, newRel.format);
                      setNewRel(null);
                    }}
                  >
                    {tx('建立')}
                  </button>
                  <button className="btn ghost small" onClick={() => setNewRel(null)}>
                    {tx('取消')}
                  </button>
                </div>
              ) : (
                <button className="btn ghost" onClick={() => setNewRel({ name: '', format: 'text' })}>
                  <Icon name="plus" /> {tx('新增屬性')}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function RelationRow({ rel, uses }: { rel: Relation; uses: number }) {
  const pop = usePopover();
  return (
    <>
    <div className="rel-table-row">
      <span className="rel-icon">{FORMAT_ICON[rel.format]}</span>
      {rel.readonly ? (
        <span className="grow">{rel.name}</span>
      ) : (
        <input
          className="input ghost-input grow"
          defaultValue={rel.name}
          aria-label={tx('屬性名稱')}
          onBlur={(e) => e.target.value.trim() && e.target.value !== rel.name && void updateRelation(rel.id, { name: e.target.value.trim() })}
        />
      )}
      <span className="muted small">{FORMAT_LABEL[rel.format]}</span>
      <span className="muted small rel-uses">{rel.readonly ? tx('系統') : tx('{0} 個類型', uses)}</span>
      {!rel.readonly && (
        <button className="icon-btn tiny" aria-label={tx('編輯屬性 {0}', rel.name)} title={tx('編輯屬性（格式、選項…）')} onClick={pop.open}>
          <Icon name="settings" size={14} />
        </button>
      )}
      {pop.anchor && (
        <Popover anchor={pop.anchor} onClose={pop.close} width={340}>
          <RelationEditor relKey={rel.key} onClose={pop.close} />
        </Popover>
      )}
      {!rel.system ? (
        <button
          className="icon-btn tiny"
          aria-label={tx('刪除屬性')}
          onClick={() => void appConfirm(tx('刪除屬性「{0}」？已填入的值會保留在物件中但不再顯示。', rel.name), { ok: tx('刪除'), danger: true }).then((yes) => {
            if (yes) void deleteRelation(rel.id);
          })}
        >
          <Icon name="bin" size={14} />
        </button>
      ) : (
        <span className="icon-spacer" />
      )}
    </div>
    {rel.format === 'progress' && (
      <div className="rel-table-sub">
        <ProgressRangeEditor rel={rel} />
      </div>
    )}
    </>
  );
}

export function TypePage({ id }: { id: string }) {
  const space = useSpace();
  const type = space.types.get(id);
  const iconPop = usePopover();
  const relPop = usePopover();
  const editPop = usePopover();
  const [editKey, setEditKey] = useState<string | null>(null);
  if (!type || type.deletedAt) {
    return (
      <div className="main">
        <TopBar title={tx('類型')} />
        <div className="center-msg">{tx('找不到這個類型。')}</div>
      </div>
    );
  }
  const objects = space.all.filter((o) => o.typeId === type.id && !o.isArchived && !o.isTemplate).sort((a, b) => b.updatedAt - a.updatedAt);
  const templates = space.all.filter((o) => o.typeId === type.id && o.isTemplate && !o.isArchived);
  const rels = type.relationKeys.map((k) => space.relations.get(k)).filter((r): r is Relation => !!r);
  const fixedLayout = type.layout === 'set' || type.layout === 'collection' || type.layout === 'map';

  const move = (i: number, d: -1 | 1) => {
    const keys = [...type.relationKeys];
    const j = i + d;
    if (j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j], keys[i]];
    void updateType(type.id, { relationKeys: keys });
  };

  return (
    <div className="main">
      <TopBar title={tx('類型：{0}', type.name)}>
        {type.layout === 'map' && (
          <button className="btn small" onClick={() => navigate({ name: 'maps' })}>
            {tx('總覽圖')}
          </button>
        )}
      </TopBar>
      <div className="page-scroll">
        <div className="page-inner">
          <div className="type-head">
            <button className="type-icon big" onClick={iconPop.open} aria-label={tx('變更類型圖示')}>
              {type.icon}
            </button>
            <div className="grow">
              <input
                key={type.id + 'n'}
                className="input title-like"
                defaultValue={type.name}
                aria-label={tx('類型名稱')}
                onBlur={(e) => e.target.value.trim() && void updateType(type.id, { name: e.target.value.trim() })}
              />
              <div className="row gap wrap">
                <label className="field inline">
                  <span>{tx('複數名稱')}</span>
                  <input
                    key={type.id + 'p'}
                    className="input"
                    defaultValue={type.pluralName}
                    onBlur={(e) => e.target.value.trim() && void updateType(type.id, { pluralName: e.target.value.trim() })}
                  />
                </label>
                <label className="field inline">
                  <span>{tx('版面')}</span>
                  <Select
                    ariaLabel={tx('版面')}
                    value={type.layout}
                    disabled={fixedLayout}
                    options={(Object.keys(LAYOUT_LABEL) as Layout[])
                      .filter((l) => fixedLayout || (l !== 'set' && l !== 'collection' && l !== 'map'))
                      .map((l) => ({ value: l, label: LAYOUT_LABEL[l] }))}
                    onChange={(l) => void updateType(type.id, { layout: l })}
                  />
                </label>
              </div>
            </div>
            {!type.system && (
              <button
                className="btn danger small"
                onClick={async () => {
                  if (!(await appConfirm(tx('刪除類型「{0}」？現有物件會保留，但需要變更類型。', type.name), { ok: tx('刪除'), danger: true }))) return;
                  void deleteType(type.id);
                  navigate({ name: 'library', tab: 'types' }, true);
                }}
              >
                {tx('刪除類型')}
              </button>
            )}
          </div>

          {!fixedLayout && (
            <>
              <h2 className="section-title">{tx('屬性')}</h2>
              <p className="muted small">{tx('這些屬性會出現在每個「')}{type.name}{tx('」物件上。點名稱可編輯格式與選項。')}</p>
              <div className="rel-table">
                {rels.map((r, i) => (
                  <div key={r.key} className="rel-table-row">
                    <button className="rel-name-btn grow" aria-label={tx('編輯屬性 {0}', r.name)} title={tx('編輯屬性')} onClick={(e) => {
                      setEditKey(r.key);
                      editPop.open(e);
                    }}>
                      <span className="rel-icon">{FORMAT_ICON[r.format]}</span>
                      <span className="ellipsis">{r.name}</span>
                    </button>
                    <span className="muted small">{FORMAT_LABEL[r.format]}</span>
                    <button className="icon-btn tiny" aria-label={tx('上移')} onClick={() => move(i, -1)}>
                      ↑
                    </button>
                    <button className="icon-btn tiny" aria-label={tx('下移')} onClick={() => move(i, 1)}>
                      ↓
                    </button>
                    <button
                      className="icon-btn tiny"
                      aria-label={tx('移除')}
                      onClick={() => void updateType(type.id, { relationKeys: type.relationKeys.filter((k) => k !== r.key) })}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </div>
                ))}
                <button className="btn ghost" onClick={relPop.open}>
                  <Icon name="plus" /> {tx('新增屬性')}
                </button>
              </div>

              <h2 className="section-title">{tx('範本')}</h2>
              <div className="template-row">
                {templates.map((t) => (
                  <div key={t.id} className={`template-card ${t.relations.__defaultTemplate ? 'default' : ''}`}>
                    <button className="template-open" onClick={() => openObject(t.id)}>
                      <ObjIcon obj={t} type={type} size={22} />
                      <span className="ellipsis">{t.name || tx('未命名範本')}</span>
                    </button>
                    {t.relations.__defaultTemplate ? (
                      <span className="muted small">{tx('預設')}</span>
                    ) : (
                      <button className="btn ghost small" onClick={() => void setAsDefaultTemplate(t.id)}>
                        {tx('設為預設')}
                      </button>
                    )}
                  </div>
                ))}
                <button
                  className="template-card add"
                  onClick={async () => {
                    const t = await createObject(space.space.id, type.id, { isTemplate: true, name: tx('{0}範本', type.name) });
                    openObject(t.id);
                  }}
                >
                  <Icon name="plus" /> {tx('新範本')}
                </button>
              </div>
            </>
          )}

          <div className="row between">
            <h2 className="section-title">
              {type.pluralName} · {objects.length}
            </h2>
            <button
              className="btn primary small"
              onClick={async () => {
                const o = await createWithTemplate(space.space.id, type.id);
                if (o) openObject(o.id);
              }}
            >
              <Icon name="plus" size={14} /> {tx('新增')}{type.name}
            </button>
          </div>
          <div className="grid-scroll">
            <table className="grid">
              <thead>
                <tr>
                  <th className="col-name">{tx('名稱')}</th>
                  {rels.slice(0, 5).map((r) => (
                    <th key={r.key}>
                      <span className="rel-icon">{FORMAT_ICON[r.format]}</span> {r.name}
                    </th>
                  ))}
                  <th>{tx('修改')}</th>
                </tr>
              </thead>
              <tbody>
                {objects.map((o) => (
                  <tr key={o.id}>
                    <td className="col-name">
                      <button className="name-cell" onClick={() => openObject(o.id)}>
                        <ObjIcon obj={o} type={type} /> <span className="ellipsis">{displayName(o, type.layout)}</span>
                      </button>
                    </td>
                    {rels.slice(0, 5).map((r) => (
                      <td key={r.key}>
                        <ValueEditor obj={o} rel={r} placeholder="" cell />
                      </td>
                    ))}
                    <td className="muted small">{relativeTime(o.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {objects.length === 0 && <div className="menu-empty">{tx('還沒有')}{type.name}</div>}
          </div>
        </div>
      </div>
      {iconPop.anchor && (
        <Popover anchor={iconPop.anchor} onClose={iconPop.close} width={320}>
          <EmojiPicker
            onPick={(icon) => {
              void updateType(type.id, { icon });
              iconPop.close();
            }}
          />
        </Popover>
      )}
      {editPop.anchor && editKey && (
        <Popover anchor={editPop.anchor} onClose={editPop.close} width={340}>
          <RelationEditor relKey={editKey} typeId={type.id} onClose={editPop.close} />
        </Popover>
      )}
      {relPop.anchor && (
        <Popover anchor={relPop.anchor} onClose={relPop.close} width={300}>
          <RelationPicker
            exclude={type.relationKeys}
            onPick={(key) => {
              relPop.close();
              void updateType(type.id, { relationKeys: [...type.relationKeys, key] });
            }}
          />
        </Popover>
      )}
    </div>
  );
}
