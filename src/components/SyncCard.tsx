// 設定 › Google 雲端硬碟同步.
import { useEffect, useState } from 'react';
import { isTauri } from '../lib/platform';
import { resetSyncState } from '../sync/engine';
import { getOwnClient, hasBuiltIn, setOwnClient, signIn, signOut } from '../sync/google';
import type { GoogleClient } from '../sync/client';
import { syncNow, useSync } from '../sync/controller';
import { relativeTime } from './common';
import { appAlert, appConfirm } from './dialogs';
import { tx } from '../i18n';

export function SyncCard() {
  const s = useSync();
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  /** Signing in with a client the user made (the only way in a build without EYES's own). */
  const [own, setOwn] = useState(!hasBuiltIn());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void getOwnClient().then((c) => {
      if (!c) return;
      setOwn(true);
      setClientId(c.clientId);
      setSecret(c.clientSecret);
    });
  }, []);

  if (!isTauri()) {
    return (
      <section className="settings-card">
        <h2>{tx('Google 雲端硬碟同步')}</h2>
        <p className="muted">{tx('只能在電腦版與 Android App 中使用。')}</p>
      </section>
    );
  }

  const login = async (client: GoogleClient | null) => {
    setBusy(true);
    try {
      const account = await signIn(client);
      useSync.setState({ account, state: 'idle', message: '' });
      void syncNow();
    } catch (e) {
      void appAlert(e instanceof Error ? e.message : String(e), tx('無法登入'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="settings-card sync-card">
      <h2>{tx('Google 雲端硬碟同步')}</h2>
      <p>
        {tx('讓電腦版與手機版自動同步：變更存在你 Google 雲端硬碟中 EYES 專用的隱藏資料夾，App 看不到你的其他檔案。兩台裝置都改過的內容會逐欄合併，不會互相覆蓋。')}
      </p>
      {!s.account && (
        <>
          {own && (
            <>
              <label className="field">
                <span>{tx('用戶端 ID')}</span>
                <input className="input" value={clientId} aria-label={tx('用戶端 ID')} placeholder="xxxxxxxx.apps.googleusercontent.com" onChange={(e) => setClientId(e.target.value.trim())} />
              </label>
              <label className="field">
                <span>{tx('用戶端密鑰')}</span>
                <input className="input" value={secret} aria-label={tx('用戶端密鑰')} placeholder="GOCSPX-…" onChange={(e) => setSecret(e.target.value.trim())} />
              </label>
              <p className="muted small">{tx('在 Google Cloud 建立「電腦版應用程式」類型的 OAuth 用戶端後取得（步驟見說明文件）。電腦和手機填同一組。')}</p>
            </>
          )}
          <div className="row gap wrap">
            <button
              className="btn primary"
              disabled={busy || (own && (!clientId.endsWith('.apps.googleusercontent.com') || !secret))}
              onClick={async () => {
                const client = own ? { clientId, clientSecret: secret } : null;
                // Kept even if the sign-in is given up, so it need not be pasted again.
                if (client) await setOwnClient(client);
                await login(client);
              }}
            >
              {busy ? tx('等待瀏覽器登入…') : tx('用 Google 登入')}
            </button>
            {hasBuiltIn() && (
              <button className="btn ghost" disabled={busy} onClick={() => setOwn(!own)}>
                {own ? tx('改用 EYES 的登入') : tx('使用自己的用戶端（進階）')}
              </button>
            )}
          </div>
          {hasBuiltIn() && (
            <p className="muted small">
              {own
                ? tx('之前用自己的用戶端同步過的資料，要用同一組用戶端登入才看得到。')
                : tx('筆記存在你自己的 Google 雲端硬碟，不會經過 EYES 開發者。每台裝置都用同一個 Google 帳號登入。')}
            </p>
          )}
          {busy && <p className="muted small">{tx('瀏覽器已開啟 Google 登入頁；登入並允許後，回到 EYES。')}</p>}
        </>
      )}
      {s.account && (
        <>
          <p>
            {tx('已登入：')}<b>{s.account}</b>
          </p>
          <p className={`small ${s.state === 'error' ? 'danger-text' : 'muted'}`} role="status">
            {s.state === 'syncing'
              ? tx('同步中… {0}', s.progress)
              : s.state === 'error'
                ? tx('同步失敗：{0}', s.message)
                : s.lastSync
                  ? tx('上次同步：{0}', relativeTime(s.lastSync)) + `${s.last && s.last.pulled + s.last.pushed + s.last.filesUp + s.last.filesDown ? tx('（下載 {0} 批、上傳 {1} 筆、附件 ↑{2} ↓{3}）', s.last.pulled, s.last.pushed, s.last.filesUp, s.last.filesDown) : ''}`
                  : s.message || tx('尚未同步')}
          </p>
          <div className="row gap wrap">
            <button className="btn primary" disabled={s.state === 'syncing'} onClick={() => void syncNow()}>
              {tx('立即同步')}
            </button>
            <button
              className="btn"
              onClick={async () => {
                if (!(await appConfirm(tx('登出 Google？這台裝置的資料會保留，只是不再同步。'), { ok: tx('登出') }))) return;
                await signOut();
                await resetSyncState();
                useSync.setState({ account: null, state: 'off', lastSync: null, last: null });
              }}
            >
              {tx('登出')}
            </button>
          </div>
          <p className="muted small">{tx('開啟 App、每分鐘、回到 App 及離開 App 時都會自動同步。第一次同步會上傳所有資料與附件，可能需要幾分鐘。')}</p>
        </>
      )}
    </section>
  );
}
