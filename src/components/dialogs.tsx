// Alerts, confirmations and text prompts in the app's own style (in place of
// window.alert / confirm / prompt, which Android shows as system dialogs).
//   await appAlert('…');  if (await appConfirm('…', { danger: true })) …;  const name = await appPrompt('…', '預設');
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { Modal } from './common';

interface Dialog {
  id: number;
  kind: 'alert' | 'confirm' | 'prompt' | 'choose';
  /** `choose`: the choices, one per row. */
  choices?: Choice[];
  title: string;
  message: string;
  value?: string;
  ok: string;
  danger?: boolean;
  resolve: (v: unknown) => void;
}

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

export const appAlert = (message: string, title = '提示'): Promise<void> => open<void>({ kind: 'alert', title, message, ok: '好' });
export const appConfirm = (message: string, opts: { title?: string; ok?: string; danger?: boolean } = {}): Promise<boolean> =>
  open<boolean>({ kind: 'confirm', title: opts.title ?? '確認', message, ok: opts.ok ?? '確定', danger: opts.danger });
export const appPrompt = (message: string, value = '', opts: { title?: string; ok?: string } = {}): Promise<string | null> =>
  open<string | null>({ kind: 'prompt', title: opts.title ?? message, message: opts.title ? message : '', value, ok: opts.ok ?? '確定' });

/** Pick one of several choices; null when cancelled. */
export const appChoose = (title: string, choices: Choice[], message = ''): Promise<string | null> =>
  open<string | null>({ kind: 'choose', title, message, choices, ok: '' });

/** Shows the open dialogs; rendered once in the app. */
export function DialogHost() {
  const list = useDialogs((s) => s.list);
  const d = list[0];
  if (!d) return null;
  return <DialogView key={d.id} d={d} />;
}

function DialogView({ d }: { d: Dialog }) {
  const [value, setValue] = useState(d.value ?? '');
  const input = useRef<HTMLInputElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (d.kind === 'prompt') input.current?.select();
    else if (d.kind !== 'choose') okRef.current?.focus();
  }, [d.kind]);
  const cancel = () => close(d, d.kind === 'confirm' ? false : d.kind === 'prompt' || d.kind === 'choose' ? null : undefined);
  const ok = () => close(d, d.kind === 'confirm' ? true : d.kind === 'prompt' ? value : undefined);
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
        {d.kind === 'choose' && (
          <div className="menu dialog-choices" role="listbox" aria-label={d.title}>
            {d.choices?.map((c) => (
              <button key={c.value} role="option" aria-selected={false} className="menu-item" onClick={() => close(d, c.value)}>
                {c.icon !== undefined && <span className="menu-emoji">{c.icon}</span>}
                <span className="grow">{c.label}</span>
                {c.hint && <span className="hint">{c.hint}</span>}
              </button>
            ))}
          </div>
        )}
        <div className="row gap end dialog-actions">
          {d.kind !== 'alert' && (
            <button className="btn" onClick={cancel}>
              取消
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
