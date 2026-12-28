// Editing a property (屬性) itself: its name, format, options, range; deleting it.
// Opened from a page's 屬性 panel, 資料庫 › 屬性 and a type's page.
import { useState } from 'react';
import type { RelationFormat } from '../db/schema';
import { OPTION_COLORS } from '../db/schema';
import { addOption, deleteRelation, duplicateRelation, updateRelation } from '../db/repo';
import { useSpace } from '../state/space';
import { useUI } from '../state/ui';
import { Select } from './Select';
import { Icon, Tag } from './common';
import { appConfirm } from './dialogs';
import { COLOR_NAMES, FORMAT_ICON, FORMAT_LABEL, ProgressRangeEditor } from './RelationValue';
import { tx } from '../i18n';

export function RelationEditor({ relKey, typeId, objId, onClose }: { relKey: string; /** Where it was opened: a copy goes there too. */ typeId?: string; objId?: string; onClose: () => void }) {
  const space = useSpace();
  const showToast = useUI((x) => x.showToast);
  // A copy made here is what is edited next (the original until it is there).
  const [copyKey, setCopyKey] = useState<string | null>(null);
  const copied = copyKey ? space.relations.get(copyKey) : undefined;
  const rel = copied ?? space.relations.get(relKey);
  const [newOpt, setNewOpt] = useState('');
  if (!rel) return <div className="menu-empty">{tx('這個屬性已刪除')}</div>;
  const uses = space.typeList.filter((t) => t.relationKeys.includes(rel.key));
  if (rel.readonly) {
    return (
      <div className="rel-editor">
        <div className="menu-header">
          <span className="rel-icon">{FORMAT_ICON[rel.format]}</span> {rel.name}
        </div>
        <p className="muted small">{tx('系統屬性，由 App 自動計算，不能修改。')}</p>
      </div>
    );
  }
  const changeFormat = async (format: RelationFormat) => {
    if (format === rel.format) return;
    const ok = await appConfirm(tx('把「{0}」從「{1}」改成「{2}」？已填入的值不符合新格式時會顯示不出來（值本身會保留）。', rel.name, FORMAT_LABEL[rel.format], FORMAT_LABEL[format]), { ok: tx('改格式') });
    if (ok) void updateRelation(rel.id, { format });
  };
  return (
    <div className="rel-editor" aria-label={tx('編輯屬性 {0}', rel.name)}>
      <label className="field">
        <span>{tx('屬性名稱')}</span>
        <input
          key={`${rel.key}:${rel.name}`}
          autoFocus={!!copied}
          onFocus={(e) => copied && e.target.select()}
          className="input"
          defaultValue={rel.name}
          aria-label={tx('屬性名稱')}
          onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== rel.name && void updateRelation(rel.id, { name: e.target.value.trim() })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </label>
      <label className="field">
        <span>{tx('格式')}</span>
        <Select
          ariaLabel={tx('屬性格式')}
          value={rel.format}
          disabled={rel.system}
          options={(Object.keys(FORMAT_LABEL) as RelationFormat[]).map((f) => ({ value: f, label: FORMAT_LABEL[f], icon: <span className="rel-icon">{FORMAT_ICON[f]}</span> }))}
          onChange={(f) => void changeFormat(f)}
        />
      </label>

      {(rel.format === 'select' || rel.format === 'tag') && (
        <div className="field">
          <span>{tx('選項')}</span>
          <div className="rel-options">
            {rel.options.map((o) => (
              <div key={o.id} className="rel-option-row">
                <Tag label={o.label} color={o.color} icon={o.icon} />
                <input
                  key={o.label}
                  className="input"
                  defaultValue={o.label}
                  aria-label={tx('選項名稱 {0}', o.label)}
                  onBlur={(e) => {
                    const label = e.target.value.trim();
                    if (label && label !== o.label) void updateRelation(rel.id, { options: rel.options.map((x) => (x.id === o.id ? { ...x, label } : x)) });
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                />
                <Select
                  ariaLabel={tx('選項顏色 {0}', o.label)}
                  value={o.color}
                  options={OPTION_COLORS.map((c) => ({ value: c, label: COLOR_NAMES[c], icon: <span className={`tag-dot c-${c}`} /> }))}
                  onChange={(color) => void updateRelation(rel.id, { options: rel.options.map((x) => (x.id === o.id ? { ...x, color } : x)) })}
                />
                <button
                  className="icon-btn tiny"
                  aria-label={tx('刪除選項 {0}', o.label)}
                  onClick={async () => {
                    if (await appConfirm(tx('刪除選項「{0}」？已選了它的物件會變成沒有這個值。', o.label), { ok: tx('刪除'), danger: true }))
                      void updateRelation(rel.id, { options: rel.options.filter((x) => x.id !== o.id) });
                  }}
                >
                  <Icon name="bin" size={13} />
                </button>
              </div>
            ))}
            <div className="rel-option-row">
              <input
                className="input"
                placeholder={tx('新增選項…')}
                aria-label={tx('新增選項')}
                value={newOpt}
                onChange={(e) => setNewOpt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newOpt.trim()) {
                    void addOption(rel.id, newOpt.trim());
                    setNewOpt('');
                  }
                }}
              />
              <button
                className="btn small"
                disabled={!newOpt.trim()}
                onClick={() => {
                  void addOption(rel.id, newOpt.trim());
                  setNewOpt('');
                }}
              >
                {tx('新增')}
              </button>
            </div>
          </div>
        </div>
      )}

      {rel.format === 'progress' && (
        <div className="field">
          <span>{tx('範圍')}</span>
          <ProgressRangeEditor rel={rel} />
        </div>
      )}

      {rel.format === 'object' && (
        <label className="field">
          <span>{tx('只能選這個類型的物件')}</span>
          <Select
            ariaLabel={tx('物件類型限制')}
            value={rel.objectTypes?.[0] ?? ''}
            options={[{ value: '', label: tx('任何類型') }, ...space.typeList.map((t) => ({ value: t.id, label: t.name, icon: <span className="menu-emoji">{t.icon}</span> }))]}
            onChange={(id) => void updateRelation(rel.id, { objectTypes: id ? [id] : [] })}
          />
        </label>
      )}

      <p className="muted small">{uses.length ? tx('用在類型：{0}', uses.map((t) => t.name).join('、')) : tx('沒有類型使用（只加在個別物件上）')}</p>
      <button
        className="menu-item"
        onClick={async () => {
          const copy = await duplicateRelation(rel.id, { typeId, objId });
          if (!copy) return;
          setCopyKey(copy.key);
          showToast(tx('已建立「{0}」', copy.name));
        }}
      >
        <Icon name="copy" /> {tx('建立副本')}
      </button>
      {!rel.system && (
        <button
          className="menu-item danger"
          onClick={async () => {
            if (!(await appConfirm(tx('刪除屬性「{0}」？已填入的值會保留在物件中但不再顯示。', rel.name), { ok: tx('刪除'), danger: true }))) return;
            onClose();
            void deleteRelation(rel.id);
          }}
        >
          <Icon name="bin" /> {tx('刪除屬性')}
        </button>
      )}
    </div>
  );
}
