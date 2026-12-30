// Settings › 快速記錄 (the computer app).
import { useEffect, useState } from 'react';
import { keysOf, keysText, quick, QUICK_KEYS, setQuick, useQuick } from '../lib/quick';
import { SettingsPage } from './PetSettings';
import { tx } from '../i18n';

export function QuickSettings() {
  const { on, keys, stay, error } = useQuick();
  return (
    <SettingsPage title={tx('快速記錄')} up={{ name: 'settings' }} upName={tx('設定')}>
      <section className="settings-card">
        <label className="check-line">
          <input type="checkbox" checked={on} onChange={(e) => setQuick({ on: e.target.checked })} /> {tx('用快捷鍵快速記錄')}
        </label>
        <p className="muted small">{tx('在任何程式裡按下快捷鍵，會跳出一個小視窗。寫下的內容會變成目前空間的一個頁面，並列在首頁的「已分享項目」，之後再整理。')}</p>
        {on && (
          <>
            <Keys keys={keys} />
            {error && (
              <p className="danger-text small" role="alert">
                {error}
              </p>
            )}
            <label className="check-line">
              <input type="checkbox" checked={stay} onChange={(e) => setQuick({ stay: e.target.checked })} /> {tx('關閉視窗後，EYES 留在背景')}
            </label>
            <p className="muted small">{tx('關閉後快捷鍵仍然可用。工作列時鐘旁的 EYES 圖示可以再打開它，或結束它。不勾選的話，只有 EYES 開著時才能快速記錄。')}</p>
            <button className="btn" onClick={() => void quick('open')}>
              {tx('試試看')}
            </button>
          </>
        )}
      </section>
    </SettingsPage>
  );
}

/** Shows the shortcut; pressed, it waits for another. */
function Keys({ keys }: { keys: string }) {
  const [waiting, setWaiting] = useState(false);
  const [wrong, setWrong] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') return setWaiting(false);
      const k = keysOf(e);
      if (k === null) return;
      setWrong(!k);
      if (!k) return;
      setQuick({ keys: k });
      setWaiting(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [waiting]);
  return (
    <div className="quick-keys">
      <span>{tx('快捷鍵')}</span>
      <button className={`btn small${waiting ? ' on' : ''}`} aria-live="polite" onClick={() => (setWrong(false), setWaiting(!waiting))} onBlur={() => setWaiting(false)}>
        {waiting ? tx('按下新的快捷鍵…') : keysText(keys)}
      </button>
      {!waiting && keys !== QUICK_KEYS && (
        <button className="btn small ghost" onClick={() => setQuick({ keys: QUICK_KEYS })}>
          {tx('恢復預設')}
        </button>
      )}
      {wrong && <span className="muted small">{tx('請搭配 Ctrl、Alt 或 Win，或使用 F1–F24。')}</span>}
    </div>
  );
}
