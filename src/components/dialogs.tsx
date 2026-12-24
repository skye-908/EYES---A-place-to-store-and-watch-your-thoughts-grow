// Alerts, confirmations and text prompts in the app's own style (in place of
// window.alert / confirm / prompt, which Android shows as system dialogs).
//   await appAlert('…');  if (await appConfirm('…', { danger: true })) …;  const name = await appPrompt('…', '預設');
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { Emo, Modal } from './common';
import { tx } from '../i18n';

interface Dialog {
  id: number;
  kind: 'alert' | 'confirm' | 'prompt' | 'choose' | 'pair';
  /** `pair`: the second field (several lines), and the two fields' labels. */
  value2?: string;
  labels?: [string, string];
  /** `pair`: an optional date-time field (as `YYYY-MM-DDTHH:mm`). */
  when?: { label: string; value: string };
  /** `pair`: an optional checkbox (off and greyed out with `disabled`, which says why). */
  check?: { label: string; value: boolean; disabled?: string };
  /** `choose`: the choices, one per row. */
  choices?: Choice[];
  title: string;
  message: string;
  value?: string;
  ok: string;
  /** `confirm`: the other button, when it is not 取消. */
  cancel?: string;
  danger?: boolean;
  resolve: (v: unknown) => void;
}

/** More choices than this: a box to search them. */
const SEARCH_FROM = 10;

export interface Choice {
  value: string;
  label: string;
  icon?: string;
  hint?: string;
}

const useDialogs = create<{ list: Dialog[] }>(() => ({ list: [] }));
let seq = 0;

function open<T>(d: Omit<Dialog, 'id' | 'resolve'>): Promise<T> {
  return new Promise<T>((resolve) => {
    const dialog: Dialog = { ...d, id: ++seq, resolve: resolve as (v: unknown) => void };
    useDialogs.setState((s) => ({ list: [...s.list, dialog] }));
  });
}
const close = (d: Dialog, v: unknown) => {
  useDialogs.setState((s) => ({ list: s.list.filter((x) => x.id !== d.id) }));
  d.resolve(v);
};

export const appAlert = (message: string, title = tx('提示')): Promise<void> => open<void>({ kind: 'alert', title, message, ok: tx('好') });
export const appConfirm = (message: string, opts: { title?: string; ok?: string; cancel?: string; danger?: boolean } = {}): Promise<boolean> =>
  open<boolean>({ kind: 'confirm', title: opts.title ?? tx('確認'), message, ok: opts.ok ?? tx('確定'), cancel: opts.cancel, danger: opts.danger });
export const appPrompt = (message: string, value = '', opts: { title?: string; ok?: string } = {}): Promise<string | null> =>
  open<string | null>({ kind: 'prompt', title: opts.title ?? message, message: opts.title ? message : '', value, ok: opts.ok ?? tx('確定') });

/** Pick one of several choices; null when cancelled. */
export const appChoose = (title: string, choices: Choice[], message = ''): Promise<string | null> =>
  open<string | null>({ kind: 'choose', title, message, choices, ok: '' });

/** A name and a longer text (e.g. an edit to-do); null when cancelled. */
export const appPair = (
  title: string,
  value: string,
  value2: string,
  opts: { labels: [string, string]; ok?: string; when?: { label: string; value: string }; check?: { label: string; value: boolean; disabled?: string } },
): Promise<{ value: string; value2: string; when: string; check: boolean } | null> =>
  open<{ value: string; value2: string; when: string; check: boolean } | null>({ kind: 'pair', title, message: '', value, value2, labels: opts.labels, ok: opts.ok ?? tx('確定'), when: opts.when, check: opts.check });

/** Shows the open dialogs; rendered once in the app. */
export function DialogHost() {
  const list = useDialogs((s) => s.list);
  const d = list[0];
  if (!d) return null;
  return <DialogView key={d.id} d={d} />;
}

function DialogView({ d }: { d: Dialog }) {
  const [value, setValue] = useState(d.value ?? '');
  const [value2, setValue2] = useState(d.value2 ?? '');
  const [when, setWhen] = useState(d.when?.value ?? '');
  const [check, setCheck] = useState(d.check?.value ?? false);
  const input = useRef<HTMLInputElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (d.kind === 'prompt' || d.kind === 'pair') input.current?.select();
    else if (d.kind !== 'choose') okRef.current?.focus();
  }, [d.kind]);
  const cancel = () => close(d, d.kind === 'confirm' ? false : d.kind === 'prompt' || d.kind === 'choose' || d.kind === 'pair' ? null : undefined);
  const ok = () => close(d, d.kind === 'confirm' ? true : d.kind === 'prompt' ? value : d.kind === 'pair' ? { value, value2, when, check } : undefined);
  return (
    <Modal title={d.title} onClose={cancel}>
      <div className="dialog" role="alertdialog" aria-label={d.title}>
        {d.message && <p className="dialog-message">{d.message}</p>}
        {d.kind === 'prompt' && (
          <input
            ref={input}
            className="input dialog-input"
            value={value}
            aria-label={d.title}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && ok()}
          />
        )}
        {d.kind === 'pair' && (
          <>
            <label className="field">
              <span>{d.labels?.[0]}</span>
              <input ref={input} className="input dialog-input" value={value} aria-label={d.labels?.[0]} onChange={(e) => setValue(e.target.value)} />
            </label>
            <label className="field">
              <span>{d.labels?.[1]}</span>
              <textarea className="input dialog-textarea" rows={4} value={value2} aria-label={d.labels?.[1]} onChange={(e) => setValue2(e.target.value)} />
            </label>
            {d.when && (
              <label className="field">
                <span>{d.when.label}</span>
                <span className="row gap">
                  <input className="input grow" type="datetime-local" value={when} aria-label={d.when.label} onChange={(e) => setWhen(e.target.value)} />
                  {when && (
                    <button className="btn small ghost" type="button" onClick={() => setWhen('')}>
                      {tx('清除')}
                    </button>
                  )}
                </span>
              </label>
            )}
            {d.check && (
              <label className="dialog-check">
                <input type="checkbox" checked={check} disabled={!!d.check.disabled && !check} aria-label={d.check.label} onChange={(e) => setCheck(e.target.checked)} />
                <span>{d.check.label}</span>
                {d.check.disabled && !check && <span className="muted small">{d.check.disabled}</span>}
              </label>
            )}
          </>
        )}
        {d.kind === 'choose' && (
          <div className="menu dialog-choices" role="listbox" aria-label={d.title}>
            {(d.choices?.length ?? 0) > SEARCH_FROM && (
              <input className="input" placeholder={tx('搜尋…')} aria-label={tx('搜尋')} value={value} onChange={(e) => setValue(e.target.value)} />
            )}
            {d.choices?.filter((c) => !value.trim() || `${c.label} ${c.hint ?? ''}`.toLowerCase().includes(value.trim().toLowerCase())).slice(0, 100).map((c) => (
              <button key={c.value} role="option" aria-selected={false} className="menu-item" onClick={() => close(d, c.value)}>
                {c.icon !== undefined && <span className="menu-emoji"><Emo e={c.icon} /></span>}
                <span className="grow">{c.label}</span>
                {c.hint && <span className="hint">{c.hint}</span>}
              </button>
            ))}
          </div>
        )}
        <div className="row gap end dialog-actions">
          {d.kind !== 'alert' && (
            <button className="btn" onClick={cancel}>
              {d.cancel ?? tx('取消')}
            </button>
          )}
          {d.kind !== 'choose' && (
            <button ref={okRef} className={`btn ${d.danger ? 'danger-fill' : 'primary'}`} onClick={ok}>
              {d.ok}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
