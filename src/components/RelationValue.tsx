import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { EyesObject, OptionColor, Relation, RelationValue } from '../db/schema';
import { OPTION_COLORS } from '../db/schema';
import { addOption, changeType, setRelationValue, updateRelation } from '../db/repo';
import { getValue, isEmpty } from '../lib/query';
import { useKept } from '../lib/useKept';
import { useSpace } from '../state/space';
import { openObject, navigate } from '../state/router';
import { EmojiPicker, Emo, Icon, Modal, ObjIcon, Popover, Tag, formatDate, usePopover } from './common';
import { TabInk } from './motion';
import { tx } from '../i18n';

export const COLOR_NAMES: Record<OptionColor, string> = {
  grey: tx('灰'),
  yellow: tx('黃'),
  orange: tx('橙'),
  red: tx('紅'),
  pink: tx('粉'),
  purple: tx('紫'),
  blue: tx('藍'),
  ice: tx('冰藍'),
  teal: tx('青'),
  lime: tx('萊姆'),
};

export const FORMAT_LABEL: Record<Relation['format'], string> = {
  text: tx('文字'),
  number: tx('數字'),
  date: tx('日期'),
  checkbox: tx('核取方塊'),
  select: tx('單選'),
  tag: tx('多選標籤'),
  url: tx('網址'),
  email: tx('電子郵件'),
  phone: tx('電話'),
  object: tx('物件'),
  progress: tx('數字條'),
};

export const FORMAT_ICON: Record<Relation['format'], string> = {
  text: 'Aa',
  number: '#',
  date: '📅',
  checkbox: '☑',
  select: '◉',
  tag: '🏷',
  url: '🔗',
  email: '@',
  phone: '☎',
  object: '◇',
  progress: '▰',
};

/** A 數字條 property's range (set on the property, shared by every object). */
export const progressRange = (rel: Relation): [number, number] => [rel.min ?? 0, rel.max ?? 100];

/** A 數字條 value as text: the property's fixed decimal places, or as many as it needs, up to 3. */
export function formatProgress(rel: Relation, n: number): string {
  if (rel.decimals !== undefined) return n.toFixed(Math.max(0, Math.min(3, rel.decimals)));
  return String(Number(n.toFixed(3)));
}

/** A 數字條 value as a bar or as cells (the property's style); `big` in a page's relation block. */
export function ProgressMeter({ rel, value, big }: { rel: Relation; value: number | null; big?: boolean }) {
  const [min, max] = progressRange(rel);
  const pct = value === null ? 0 : progressPct(rel, value);
  const over = value !== null && (value > max || value < min);
  const aria = { role: 'meter', 'aria-valuemin': min, 'aria-valuemax': max, 'aria-valuenow': value ?? min, 'aria-label': rel.name } as const;
  if (rel.progressStyle === 'cells') {
    const n = progressCells(rel);
    // As it is: a cell can be partly filled (2.5 of 5 → two cells and half of the third).
    const filled = (pct / 100) * n;
    return (
      <span className={`progress-cells ${big ? 'big' : ''} ${over ? 'over' : ''}`} {...aria}>
        {Array.from({ length: n }, (_, i) => {
          const f = Math.max(0, Math.min(1, filled - i));
          return <span key={i} className={f >= 1 ? 'on' : f > 0 ? 'part' : ''} style={f > 0 && f < 1 ? ({ '--fill': `${f * 100}%` } as CSSProperties) : undefined} />;
        })}
      </span>
    );
  }
  return big ? (
    <div className="progress-track" {...aria}>
      <div className={`progress-fill ${over ? 'over' : ''}`} style={{ width: `${pct}%` }} />
    </div>
  ) : (
    <span className="progress-inline-track" {...aria}>
      <span className={`progress-inline-fill ${over ? 'over' : ''}`} style={{ width: `${pct}%` }} />
    </span>
  );
}

/** How many cells: always ten, so every 數字條 compares at a glance. */
export function progressCells(_rel: Relation): number {
  return 10;
}

/** How full the bar is for a value, 0–100. */
export function progressPct(rel: Relation, v: number): number {
  const [min, max] = progressRange(rel);
  return max > min ? Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100)) : 0;
}

/** Read-only rendering of a value. */
/** In a set's view: the tag / select columns it shows as icons only. */
export const IconOnlyKeys = createContext<string[]>([]);

export function ValueView({ obj, rel, empty = '' }: { obj: EyesObject; rel: Relation; empty?: string }) {
  const ctx = useSpace();
  const iconOnly = useContext(IconOnlyKeys).includes(rel.key);
  const v = getValue(obj, rel.key, ctx);
  if (rel.format === 'checkbox') {
    return <span className={`checkbox static ${v ? 'on' : ''}`}>{v ? <Icon name="check" size={12} /> : null}</span>;
  }
  if (isEmpty(v)) return <span className="value-empty">{empty}</span>;
  switch (rel.format) {
    case 'progress': {
      const n = Number(v);
      return (
        <span className="progress-inline">
          <b>{formatProgress(rel, n)}</b>
          <ProgressMeter rel={rel} value={n} />
        </span>
      );
    }
    case 'date':
      return <span>{formatDate(Number(v), rel.key === 'updatedAt' || rel.key === 'createdAt' || rel.key === 'lastOpenedAt')}</span>;
    case 'select':
    case 'tag': {
      const ids = Array.isArray(v) ? v : [String(v)];
      return (
        <span className="tags">
          {ids.map((id) => {
            const o = rel.options.find((x) => x.id === id);
            return o ? <Tag key={id} label={o.label} color={o.color} icon={o.icon} iconOnly={iconOnly} /> : null;
          })}
        </span>
      );
    }
    case 'object': {
      const ids = Array.isArray(v) ? v : [String(v)];
      return (
        <span className="chips">
          {ids.map((id) => {
            const t = ctx.types.get(id);
            if (t)
              return (
                <button key={id} className="chip" onClick={(e) => (e.stopPropagation(), navigate({ name: 'type', id }))}>
                  {t.icon} {t.name}
                </button>
              );
            const o = ctx.objects.get(id);
            if (!o) return null;
            return (
              <button key={id} className="chip" onClick={(e) => (e.stopPropagation(), openObject(id))}>
                <ObjIcon obj={o} type={ctx.typeOf(o)} size={14} /> {o.name || tx('未命名')}
              </button>
            );
          })}
        </span>
      );
    }
    case 'url':
      return (
        <a href={String(v)} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="value-link">
          {String(v).replace(/^https?:\/\//, '')}
        </a>
      );
    case 'email':
      return <a href={`mailto:${v}`} className="value-link" onClick={(e) => e.stopPropagation()}>{String(v)}</a>;
    case 'phone':
      return <a href={`tel:${v}`} className="value-link" onClick={(e) => e.stopPropagation()}>{String(v)}</a>;
    default:
      return <span className="value-text">{String(v)}</span>;
  }
}

/** Clickable value that opens the right editor. */
export function ValueEditor({ obj, rel, placeholder = tx('空白'), cell }: { obj: EyesObject; rel: Relation; placeholder?: string; cell?: boolean }) {
  const ctx = useSpace();
  const pop = usePopover();
  const [editing, setEditing] = useState(false);
  const readonly = rel.readonly && rel.key !== 'name' && rel.key !== 'description' && rel.key !== 'type';
  const v = getValue(obj, rel.key, ctx);

  if (rel.format === 'checkbox') {
    return (
      <button
        className={`checkbox ${v ? 'on' : ''}`}
        role="checkbox"
        aria-checked={!!v}
        aria-label={rel.name}
        disabled={readonly}
        onClick={(e) => {
          e.stopPropagation();
          void setRelationValue(obj.id, rel.key, !v);
        }}
      >
        {v ? <Icon name="check" size={12} /> : null}
      </button>
    );
  }

  const inline = ['text', 'number', 'url', 'email', 'phone', 'progress'].includes(rel.format);
  if (inline && editing && !readonly) {
    return <InlineInput obj={obj} rel={rel} onDone={() => setEditing(false)} />;
  }

  return (
    <>
      <div
        className={`value ${cell ? 'cell-value' : ''} ${readonly ? 'readonly' : ''}`}
        tabIndex={readonly ? -1 : 0}
        role="button"
        onClick={(e) => {
          if (readonly) return;
          e.stopPropagation();
          if (inline) setEditing(true);
          else pop.open(e);
        }}
        onKeyDown={(e) => {
          if (readonly || e.key !== 'Enter') return;
          if (inline) setEditing(true);
          else pop.open(e);
        }}
      >
        <ValueView obj={obj} rel={rel} empty={readonly ? '' : placeholder} />
      </div>
      {pop.anchor && (
        <Popover anchor={pop.anchor} onClose={pop.close} width={rel.format === 'date' ? 260 : 300}>
          {rel.format === 'date' && <DateEditor obj={obj} rel={rel} onClose={pop.close} />}
          {(rel.format === 'select' || rel.format === 'tag') && <OptionsEditor obj={obj} rel={rel} onClose={pop.close} />}
          {rel.format === 'object' && rel.key === 'type' && <TypeChooser obj={obj} onClose={pop.close} />}
          {rel.format === 'object' && rel.key !== 'type' && <ObjectValueEditor obj={obj} rel={rel} />}
        </Popover>
      )}
    </>
  );
}

function InlineInput({ obj, rel, onDone }: { obj: EyesObject; rel: Relation; onDone: () => void }) {
  const ctx = useSpace();
  const cur = getValue(obj, rel.key, ctx);
  const [text, setText] = useState(cur == null ? '' : String(cur));
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const kept = useKept();
  const write = (text: string) => {
    let value: RelationValue = text.trim();
    const numeric = rel.format === 'number' || rel.format === 'progress';
    if (numeric) value = text.trim() === '' ? null : Number(text);
    if (numeric && Number.isNaN(value)) value = null;
    if (rel.format === 'url' && value && !/^[a-z]+:/i.test(String(value))) value = `https://${value}`;
    if (value !== cur) void setRelationValue(obj.id, rel.key, value === '' ? null : value);
  };
  const done = () => {
    kept.flush();
    onDone();
  };
  return (
    <input
      ref={ref}
      className="input value-input"
      type={rel.format === 'number' || rel.format === 'progress' ? 'number' : rel.format === 'email' ? 'email' : rel.format === 'phone' ? 'tel' : 'text'}
      value={text}
      onChange={(e) => {
        const v = e.target.value;
        setText(v);
        // Not a number yet ("-", "1e"): what was there stays.
        if (e.target.validity.badInput) kept.drop();
        else kept.touch(() => write(v));
      }}
      onBlur={done}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') done();
        if (e.key === 'Escape') {
          kept.drop();
          onDone();
        }
      }}
    />
  );
}

function toDateInput(t: number | null): string {
  if (!t) return '';
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function DateEditor({ obj, rel, onClose }: { obj: EyesObject; rel: Relation; onClose: () => void }) {
  const v = obj.relations[rel.key];
  const set = (t: number | null) => {
    void setRelationValue(obj.id, rel.key, t);
    onClose();
  };
  const day = (offset: number) => {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + offset);
    return d.getTime();
  };
  return (
    <div className="date-editor">
      <input
        className="input"
        type="date"
        value={toDateInput(typeof v === 'number' ? v : null)}
        onChange={(e) => {
          if (!e.target.value) return set(null);
          const [y, m, d] = e.target.value.split('-').map(Number);
          set(new Date(y, m - 1, d, 12).getTime());
        }}
      />
      <div className="menu">
        <button className="menu-item" onClick={() => set(day(0))}>{tx('今天')}</button>
        <button className="menu-item" onClick={() => set(day(1))}>{tx('明天')}</button>
        <button className="menu-item" onClick={() => set(day(7))}>{tx('一週後')}</button>
        <button className="menu-item danger" onClick={() => set(null)}>{tx('清除')}</button>
      </div>
    </div>
  );
}

/** The options of a 單選 / 多選 property. One choice closes it (單選); 多選 stays open. */
function OptionsEditor({ obj, rel, onClose }: { obj: EyesObject; rel: Relation; onClose: () => void }) {
  const ctx = useSpace();
  const live = ctx.relations.get(rel.key) ?? rel;
  const [q, setQ] = useState('');
  const [editOpt, setEditOpt] = useState<string | null>(null);
  const [iconFor, setIconFor] = useState<string | null>(null);
  const setOptIcon = (id: string, icon: string | undefined) =>
    void updateRelation(live.id, { options: live.options.map((x) => (x.id === id ? { ...x, icon } : x)) });
  const raw = obj.relations[rel.key];
  const selected: string[] = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  const multi = live.format === 'tag';
  const filtered = live.options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase()));
  const exact = live.options.some((o) => o.label === q.trim());

  const toggle = (id: string) => {
    let next: RelationValue;
    if (multi) next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    else next = selected[0] === id ? null : id;
    void setRelationValue(obj.id, rel.key, next);
    if (!multi) onClose();
  };
  const create = async () => {
    const label = q.trim();
    if (!label) return;
    const opt = await addOption(live.id, label);
    setQ('');
    void setRelationValue(obj.id, rel.key, multi ? [...selected, opt.id] : opt.id);
    if (!multi) onClose();
  };

  return (
    <div className="options-editor">
      <input
        className="input"
        autoFocus
        placeholder={multi ? tx('搜尋或建立標籤…') : tx('搜尋或建立選項…')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          if (filtered.length === 1 && !q.trim().length) toggle(filtered[0].id);
          else if (exact) toggle(live.options.find((o) => o.label === q.trim())!.id);
          else void create();
        }}
      />
      <div className="menu">
        {filtered.map((o) => (
          <div key={o.id} className={`option-row${selected.includes(o.id) ? ' selected' : ''}`}>
            <button className="menu-item grow" aria-pressed={selected.includes(o.id)} onClick={() => toggle(o.id)}>
              <Tag label={o.label} color={o.color} icon={o.icon} />
              <span className="grow" />
              {selected.includes(o.id) && <Icon name="check" />}
            </button>
            <button className="icon-btn small" aria-label={tx('編輯選項')} onClick={() => setEditOpt(editOpt === o.id ? null : o.id)}>
              <Icon name="more" />
            </button>
            {editOpt === o.id && (
              <div className="option-edit">
                <input
                  className="input"
                  defaultValue={o.label}
                  onBlur={(e) => {
                    const label = e.target.value.trim();
                    if (label && label !== o.label)
                      void updateRelation(live.id, { options: live.options.map((x) => (x.id === o.id ? { ...x, label } : x)) });
                  }}
                />
                <div className="row gap option-icon-row">
                  <button className="btn small" aria-label={tx('選項圖示 {0}', o.label)} onClick={() => setIconFor(iconFor === o.id ? null : o.id)}>
                    {o.icon ? <Emo e={o.icon} /> : tx('＋')} {tx('圖示')}
                  </button>
                  {o.icon && (
                    <button className="btn small ghost" onClick={() => setOptIcon(o.id, undefined)}>
                      {tx('移除圖示')}
                    </button>
                  )}
                </div>
                {iconFor === o.id && (
                  // Its own window, so the list of options stays as it is.
                  <Modal title={tx('「{0}」的圖示', o.label)} onClose={() => setIconFor(null)}>
                    <div className="option-icon-picker">
                      <EmojiPicker
                        onPick={(icon) => {
                          setOptIcon(o.id, icon);
                          setIconFor(null);
                        }}
                      />
                    </div>
                  </Modal>
                )}
                <div className="color-row">
                  {OPTION_COLORS.map((c) => (
                    <button
                      key={c}
                      className={`color-dot c-${c} ${o.color === c ? 'on' : ''}`}
                      title={COLOR_NAMES[c]}
                      onClick={() => void updateRelation(live.id, { options: live.options.map((x) => (x.id === o.id ? { ...x, color: c } : x)) })}
                    />
                  ))}
                </div>
                <button
                  className="menu-item danger"
                  onClick={() => {
                    void updateRelation(live.id, { options: live.options.filter((x) => x.id !== o.id) });
                    setEditOpt(null);
                  }}
                >
                  <Icon name="bin" /> {tx('刪除選項')}
                </button>
              </div>
            )}
          </div>
        ))}
        {q.trim() && !exact && (
          <button className="menu-item" onClick={() => void create()}>
            <Icon name="plus" /> {tx('建立「')}{q.trim()}{tx('」')}
          </button>
        )}
      </div>
    </div>
  );
}

function ObjectValueEditor({ obj, rel }: { obj: EyesObject; rel: Relation }) {
  const ctx = useSpace();
  const [q, setQ] = useState('');
  const raw = obj.relations[rel.key];
  const selected: string[] = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  const candidates = useMemo(() => {
    const s = q.trim().toLowerCase();
    return ctx.all
      .filter((o) => !o.isArchived && !o.isTemplate && o.id !== obj.id)
      .filter((o) => !rel.objectTypes?.length || rel.objectTypes.includes(o.typeId))
      .filter((o) => !s || (o.name || '').toLowerCase().includes(s))
      .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
      .slice(0, 30);
  }, [ctx.all, q, rel.objectTypes, obj.id]);
  const toggle = (id: string) => {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    void setRelationValue(obj.id, rel.key, next);
  };
  return (
    <div className="options-editor">
      <input className="input" autoFocus placeholder={tx('搜尋物件…')} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="menu">
        {candidates.map((o) => (
          <button key={o.id} className="menu-item" onClick={() => toggle(o.id)}>
            <ObjIcon obj={o} type={ctx.typeOf(o)} />
            <span className="grow">{o.name || tx('未命名')}</span>
            {selected.includes(o.id) && <Icon name="check" />}
          </button>
        ))}
        {candidates.length === 0 && <div className="menu-empty">{tx('沒有符合的物件')}</div>}
      </div>
    </div>
  );
}

export function TypeChooser({ obj, onClose }: { obj: EyesObject; onClose: () => void }) {
  const { typeList } = useSpace();
  return (
    <div className="menu">
      <button
        className="menu-item"
        onClick={() => {
          onClose();
          navigate({ name: 'type', id: obj.typeId });
        }}
      >
        <Icon name="settings" />
        <span className="grow">{tx('編輯類型的屬性與範本')}</span>
      </button>
      <div className="menu-sep" />
      <div className="menu-header">{tx('變更類型')}</div>
      {typeList.map((t) => (
        <button
          key={t.id}
          className="menu-item"
          onClick={() => {
            void changeType(obj.id, t.id);
            onClose();
          }}
        >
          <span className="menu-emoji">{t.icon}</span>
          <span className="grow">{t.name}</span>
          {t.id === obj.typeId && <Icon name="check" />}
        </button>
      ))}
    </div>
  );
}

/** 數字條 settings left open (object id:property key), for this session. */
const openProgressSettings = new Set<string>();

/**
 * A 數字條 property shown large (in a page's relation block): the value, a bar,
 * and the range, which belongs to the property: changing it changes it for every object.
 */
export function ProgressValue({ obj, rel }: { obj: EyesObject; rel: Relation }) {
  const ctx = useSpace();
  const raw = getValue(obj, rel.key, ctx);
  const value = isEmpty(raw) ? null : Number(raw);
  const shown = value === null ? '' : formatProgress(rel, value);
  // Open settings stay open when the page redraws this part (a save, a sync).
  const openKey = `${obj.id}:${rel.key}`;
  const [edit, setEditState] = useState(() => openProgressSettings.has(openKey));
  const setEdit = (v: boolean) => {
    if (v) openProgressSettings.add(openKey);
    else openProgressSettings.delete(openKey);
    setEditState(v);
  };
  // Typed: on the bar at once, saved after a pause (the keyboard put away or a swipe to
  // the next page takes no focus from the field).
  const [typed, setTyped] = useState<number | null>();
  const field = useRef<HTMLInputElement>(null);
  const kept = useKept();
  useEffect(() => setTyped((t) => (t === value ? undefined : t)), [value]);
  // Not controlled: the field keeps what is typed ("4.", "4.0"), and shows the saved number when left.
  useEffect(() => {
    if (field.current && field.current !== document.activeElement) field.current.value = shown;
  }, [shown]);
  const onType = (el: HTMLInputElement) => {
    const t = el.value.trim();
    const n = t === '' ? null : Number(t);
    if (el.validity.badInput || (n !== null && !Number.isFinite(n))) return;
    setTyped(n);
    kept.touch(() => void setRelationValue(obj.id, rel.key, n), 400);
  };
  return (
    <div className="progress-block progress-rel" onKeyDown={(e) => e.stopPropagation()}>
      <div className="progress-top">
        <span className="progress-label">
          <span className="rel-icon">{FORMAT_ICON.progress}</span> {rel.name}
        </span>
        <input
          ref={field}
          className="progress-value"
          type="number"
          inputMode="decimal"
          step="any"
          aria-label={tx('{0}數值', rel.name)}
          placeholder="—"
          defaultValue={shown}
          onInput={(e) => onType(e.currentTarget)}
          onBlur={(e) => {
            kept.flush();
            const n = typed === undefined ? value : typed;
            e.target.value = n === null ? '' : formatProgress(rel, n);
          }}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        <button className={`icon-btn tiny ${edit ? 'on' : ''}`} aria-label={tx('設定上下限')} title={tx('設定上下限與樣式（屬性的設定，所有物件共用）')} onClick={() => setEdit(!edit)}>
          <Icon name="settings" size={13} />
        </button>
      </div>
      <div className="progress-meter-row">
        <ProgressMeter rel={rel} value={typed === undefined ? value : typed} big />
      </div>
      {edit && <ProgressRangeEditor rel={rel} />}
    </div>
  );
}

/** 下限 / 上限 of a 數字條 property. */
export function ProgressRangeEditor({ rel }: { rel: Relation }) {
  const [min, max] = progressRange(rel);
  // Shown at once, saved to the property.
  const [decimals, setDecimalsState] = useState(rel.decimals);
  useEffect(() => setDecimalsState(rel.decimals), [rel.decimals]);
  const setDecimals = (d: number | undefined) => {
    setDecimalsState(d);
    void updateRelation(rel.id, { decimals: d });
  };
  const set = (k: 'min' | 'max', v: string) => {
    const n = Number(v);
    if (v.trim() === '' || !Number.isFinite(n) || n === (k === 'min' ? min : max)) return;
    void updateRelation(rel.id, { [k]: n });
  };
  return (
    <div className="progress-limits">
      <label>
        {tx('下限')}
        <input className="input" type="number" inputMode="decimal" aria-label={tx('下限')} defaultValue={min} key={`min${min}`} onBlur={(e) => set('min', e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
      </label>
      <label>
        {tx('上限')}
        <input className="input" type="number" inputMode="decimal" aria-label={tx('上限')} defaultValue={max} key={`max${max}`} onBlur={(e) => set('max', e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
      </label>
      <div className="seg small progress-style" role="group" aria-label={tx('數字條樣式')}>
        {(
          [
            ['bar', tx('一條式')],
            ['cells', tx('格子')],
          ] as const
        ).map(([k, label]) => (
          <button key={k} className={(rel.progressStyle ?? 'bar') === k ? 'on' : ''} aria-pressed={(rel.progressStyle ?? 'bar') === k} onClick={() => void updateRelation(rel.id, { progressStyle: k })}>
            {label}
          </button>
        ))}
        <TabInk />
      </div>
      <div className="progress-decimals">
        <label className="row gap small">
          <input type="checkbox" checked={decimals !== undefined} aria-label={tx('固定小數位數')} onChange={(e) => setDecimals(e.target.checked ? 1 : undefined)} />
          {tx('固定小數位數')}
        </label>
        {decimals !== undefined && (
          <div className="seg small" role="group" aria-label={tx('小數位數')}>
            {[0, 1, 2, 3].map((k) => (
              <button key={k} className={decimals === k ? 'on' : ''} aria-pressed={decimals === k} onClick={() => setDecimals(k)}>
                {k === 0 ? tx('整數') : tx('{0} 位', k)}
              </button>
            ))}
            <TabInk />
          </div>
        )}
      </div>
      <span className="muted small">{tx('「')}{rel.name}{tx('」的設定，所有物件共用')}</span>
    </div>
  );
}
