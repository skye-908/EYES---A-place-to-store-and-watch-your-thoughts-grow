import { useState } from 'react';
import type { EyesObject, Relation, RelationFormat } from '../db/schema';
import { addRelationToObject, createRelation, removeRelationFromObject, updateObject, updateType } from '../db/repo';
import { useSpace } from '../state/space';
import { useUI } from '../state/ui';
import { Icon, Popover, usePopover } from './common';
import { RelationEditor } from './RelationEditor';
import { navigate } from '../state/router';
import { FORMAT_ICON, FORMAT_LABEL, ValueEditor } from './RelationValue';
import { tx } from '../i18n';

export function objectRelationKeys(obj: EyesObject, typeKeys: string[]): string[] {
  const keys = ['type', ...typeKeys, ...obj.extraRelationKeys];
  return [...new Set(keys)];
}

export function RelationsPanel({ obj }: { obj: EyesObject }) {
  const space = useSpace();
  const close = useUI((s) => s.toggleRelations);
  const type = space.typeOf(obj);
  const keys = objectRelationKeys(obj, type?.relationKeys ?? []);
  const rels = keys.map((k) => space.relations.get(k)).filter((r): r is Relation => !!r);
  const system = ['description', 'createdAt', 'updatedAt', 'lastOpenedAt', 'links', 'backlinks']
    .map((k) => space.relations.get(k))
    .filter((r): r is Relation => !!r);
  const addPop = usePopover();
  const editPop = usePopover();
  const [editKey, setEditKey] = useState<string | null>(null);

  const toggleFeatured = (key: string) => {
    const f = obj.featuredKeys.includes(key) ? obj.featuredKeys.filter((k) => k !== key) : [...obj.featuredKeys, key];
    void updateObject(obj.id, { featuredKeys: f });
  };

  const row = (rel: Relation, removable: 'type' | 'object' | null) => (
    <div className="rel-row" key={rel.key}>
      <div className="rel-name">
        <button className="rel-name-btn grow" title={tx('編輯屬性')} aria-label={tx('編輯屬性 {0}', rel.name)} onClick={(e) => {
            setEditKey(rel.key);
            editPop.open(e);
          }}>
          <span className="rel-icon">{FORMAT_ICON[rel.format]}</span>
          <span className="ellipsis">{rel.name}</span>
        </button>
        <button
          className={`icon-btn tiny ${obj.featuredKeys.includes(rel.key) ? 'on' : ''}`}
          title={obj.featuredKeys.includes(rel.key) ? tx('從標題下方移除') : tx('顯示在標題下方')}
          aria-label={tx('顯示在標題下方')}
          onClick={() => toggleFeatured(rel.key)}
        >
          <Icon name="star" size={12} />
        </button>
        {removable === 'object' && (
          <button className="icon-btn tiny" title={tx('從此物件移除')} aria-label={tx('移除屬性')} onClick={() => void removeRelationFromObject(obj.id, rel.key)}>
            <Icon name="close" size={12} />
          </button>
        )}
        {removable === 'type' && type && !rel.readonly && (
          <button
            className="icon-btn tiny"
            title={tx('從類型「{0}」移除', type.name)}
            aria-label={tx('從類型移除')}
            onClick={() => void updateType(type.id, { relationKeys: type.relationKeys.filter((k) => k !== rel.key) })}
          >
            <Icon name="close" size={12} />
          </button>
        )}
      </div>
      <div className="rel-value">
        <ValueEditor obj={obj} rel={rel} />
      </div>
    </div>
  );

  return (
    <aside className="side-panel" aria-label={tx('屬性')}>
      <div className="side-head">
        <h3>{tx('屬性')}</h3>
        <button className="icon-btn" onClick={close} aria-label={tx('關閉屬性面板')}>
          <Icon name="close" />
        </button>
      </div>
      <div className="side-body">
        <div className="side-section-label row between">
          <span>{type ? tx('{0} {1} 的屬性', type.icon, type.name) : tx('屬性')}</span>
          {type && (
            <button className="btn ghost small" onClick={() => navigate({ name: 'type', id: type.id })}>
              <Icon name="settings" size={13} /> {tx('編輯類型的屬性')}
            </button>
          )}
        </div>
        {rels.map((r) => row(r, r.key === 'type' ? null : obj.extraRelationKeys.includes(r.key) ? 'object' : 'type'))}
        <button className="btn ghost full" onClick={addPop.open}>
          <Icon name="plus" /> {tx('新增屬性')}
        </button>
        <div className="side-section-label">{tx('系統')}</div>
        {system.map((r) => row(r, null))}
      </div>
      {editPop.anchor && editKey && (
        <Popover anchor={editPop.anchor} onClose={editPop.close} width={340}>
          <RelationEditor relKey={editKey} typeId={type?.id} objId={obj.id} onClose={editPop.close} />
        </Popover>
      )}
      {addPop.anchor && (
        <Popover anchor={addPop.anchor} onClose={addPop.close} width={300}>
          <RelationPicker
            exclude={keys}
            onPick={async (key, toType) => {
              addPop.close();
              if (toType && type) await updateType(type.id, { relationKeys: [...type.relationKeys, key] });
              else await addRelationToObject(obj.id, key);
            }}
            typeName={type?.name}
          />
        </Popover>
      )}
    </aside>
  );
}

/** Pick an existing relation, or create a new one. */
export function RelationPicker({
  exclude,
  onPick,
  typeName,
  system,
}: {
  exclude: string[];
  onPick: (key: string, toType: boolean) => void;
  typeName?: string;
  /** The ones kept by the app too (created, last edited…). */
  system?: boolean;
}) {
  const space = useSpace();
  const [q, setQ] = useState('');
  const [toType, setToType] = useState(false);
  const [creating, setCreating] = useState(false);
  const list = space.relationList
    .filter((r) => (system || !r.readonly) && !exclude.includes(r.key) && !r.key.startsWith('__'))
    .filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase()));

  if (creating) {
    return (
      <div className="menu">
        <div className="menu-header">{tx('「')}{q.trim()}{tx('」的格式')}</div>
        {(Object.keys(FORMAT_LABEL) as RelationFormat[]).map((f) => (
          <button
            key={f}
            className="menu-item"
            onClick={async () => {
              const rel = await createRelation(space.space.id, q.trim(), f);
              onPick(rel.key, toType);
            }}
          >
            <span className="rel-icon">{FORMAT_ICON[f]}</span>
            {FORMAT_LABEL[f]}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="options-editor">
      <input className="input" autoFocus placeholder={tx('搜尋或建立屬性…')} value={q} onChange={(e) => setQ(e.target.value)} />
      {typeName && (
        <label className="check-line">
          <input type="checkbox" checked={toType} onChange={(e) => setToType(e.target.checked)} />
          {tx('加到類型「')}{typeName}{tx('」的所有物件')}
        </label>
      )}
      <div className="menu">
        {list.map((r) => (
          <button key={r.key} className="menu-item" onClick={() => onPick(r.key, toType)}>
            <span className="rel-icon">{FORMAT_ICON[r.format]}</span>
            <span className="grow">{r.name}</span>
            <span className="hint">{FORMAT_LABEL[r.format]}</span>
          </button>
        ))}
        {q.trim() && (
          <button className="menu-item" onClick={() => setCreating(true)}>
            <Icon name="plus" /> {tx('建立屬性「')}{q.trim()}{tx('」')}
          </button>
        )}
        {!q.trim() && list.length === 0 && <div className="menu-empty">{tx('輸入名稱以建立新屬性')}</div>}
      </div>
    </div>
  );
}
