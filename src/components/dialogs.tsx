// Alerts, confirmations and text prompts in the app's own style (in place of
// window.alert / confirm / prompt, which Android shows as system dialogs).
//   await appAlert('…');  if (await appConfirm('…', { danger: true })) …;  const name = await appPrompt('…', '預設');
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { Modal } from './common';

interface Dialog {
  id: number;
  kind: 'alert' | 'confirm' | 'prompt';
  title: string;
  message: string;
  value?: string;
  ok: string;
  danger?: boolean;
  resolve: (v: unknown) => void;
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
    else okRef.current?.focus();
  }, [d.kind]);
  const cancel = () => close(d, d.kind === 'confirm' ? false : d.kind === 'prompt' ? null : undefined);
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
        <div className="row gap end dialog-actions">
          {d.kind !== 'alert' && (
            <button className="btn" onClick={cancel}>
              取消
            </button>
          )}
          <button ref={okRef} className={`btn ${d.danger ? 'danger-fill' : 'primary'}`} onClick={ok}>
            {d.ok}
          </button>
        </div>
      </div>
    </Modal>
  );
}
