// Updates inside the Windows app: 設定 › 更新, the 有新版本 question when the app opens,
// and the progress while it downloads.
import { useEffect, useState } from 'react';
import { canUpdate, checkUpdate, installUpdate, loadUpdateStatus, saveUpdateToken, updateError, useUpdate } from '../lib/update';
import { useUI } from '../state/ui';
import { appAlert, appConfirm } from './dialogs';
import { tx } from '../i18n';

const TOKEN_PAGE = 'https://github.com/settings/personal-access-tokens/new';

async function install() {
  try {
    await installUpdate();
  } catch (e) {
    void appAlert(updateError(e), tx('沒有更新成功'));
  }
}
const offer = async (version: string) => {
  const ok = await appConfirm(tx('EYES {0} 可以安裝了。更新時 EYES 會關閉再重新打開，你的內容不受影響。', version), { title: tx('有新版本'), ok: tx('立即更新'), cancel: tx('稍後') });
  if (ok) await install();
};

/** Asks when the app opens; covers the app while updating. Rendered once by the app shell. */
export function UpdateHost() {
  const { phase, percent } = useUpdate();
  useEffect(() => {
    if (!canUpdate()) return;
    const t = window.setTimeout(async () => {
      try {
        const s = await loadUpdateStatus();
        if (!s.ready || !s.hasToken) return;
        const version = await checkUpdate();
        if (version) await offer(version);
      } catch (e) {
        // Without a network it is asked again next time; a token that stopped working needs the user.
        if (String(e).includes('token')) useUI.getState().showToast(updateError(e));
      }
    }, 3000);
    return () => clearTimeout(t);
  }, []);
  if (phase !== 'downloading' && phase !== 'installing') return null;
  return (
    <div className="update-cover" role="alertdialog" aria-modal="true" aria-label={tx('正在更新 EYES')}>
      <div className="update-box">
        <b>{tx('正在更新 EYES')}</b>
        <div className="update-bar" role="progressbar" aria-valuenow={percent ?? undefined} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${percent ?? 0}%` }} />
        </div>
        <span className="muted small">{phase === 'installing' ? tx('正在安裝，EYES 會自動重新打開…') : percent === null ? tx('正在下載…') : tx('正在下載… {0}%', percent)}</span>
      </div>
    </div>
  );
}

export function UpdateCard() {
  const { ready, hasToken, phase } = useUpdate();
  const showToast = useUI((s) => s.showToast);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (canUpdate()) void loadUpdateStatus().catch((e) => showToast(updateError(e)));
  }, [showToast]);
  if (!canUpdate() || ready === null) return null;

  const save = async (value: string) => {
    setBusy(true);
    try {
      await saveUpdateToken(value);
      setToken('');
      showToast(value ? tx('權杖可以使用，已儲存在這台電腦') : tx('已移除更新權杖'));
    } catch (e) {
      void appAlert(updateError(e), tx('權杖沒有儲存'));
    } finally {
      setBusy(false);
    }
  };
  const check = async () => {
    try {
      const version = await checkUpdate();
      if (version) await offer(version);
      else showToast(tx('已經是最新版本'));
    } catch (e) {
      void appAlert(updateError(e), tx('無法檢查更新'));
    }
  };

  return (
    <section className="settings-card update-card">
      <h2>{tx('更新')}</h2>
      <p>{tx('目前版本：{0}', __APP_VERSION__)}</p>
      {!ready ? (
        <p className="muted">{tx('這個版本還沒有更新金鑰，不能在 App 內更新。')}</p>
      ) : hasToken ? (
        <>
          <p className="muted small">{tx('每次打開 EYES 時會檢查有沒有新版本。')}</p>
          <div className="row gap wrap">
            <button className="btn primary" disabled={phase !== 'idle'} onClick={() => void check()}>
              {phase === 'checking' ? tx('正在檢查…') : tx('檢查更新')}
            </button>
            <button
              className="btn ghost"
              disabled={busy}
              onClick={async () => {
                if (await appConfirm(tx('移除後，這台電腦的 EYES 不會再檢查更新。'), { title: tx('移除更新權杖？'), ok: tx('移除'), danger: true })) void save('');
              }}
            >
              {tx('移除權杖')}
            </button>
          </div>
        </>
      ) : (
        <>
          <p>{tx('EYES 的儲存庫是私人的，所以需要一個只能讀取它的 GitHub 權杖。權杖只存在這台電腦的 Windows 認證管理員，不會進入備份或同步。')}</p>
          <ol className="update-steps">
            <li>{tx('按「建立權杖」打開 GitHub，取一個名字並選擇有效期限。')}</li>
            <li>{tx('Repository access 選 Only select repositories，再選 EYES 的儲存庫。')}</li>
            <li>{tx('Permissions 加入 Contents，保持 Read-only。')}</li>
            <li>{tx('按 Generate token，複製後貼到下面。')}</li>
          </ol>
          <label className="field">
            <span>{tx('更新權杖')}</span>
            <input className="input" type="password" autoComplete="off" value={token} aria-label={tx('更新權杖')} placeholder="github_pat_…" onChange={(e) => setToken(e.target.value.trim())} />
          </label>
          <div className="row gap wrap">
            <button className="btn" onClick={() => void import('@tauri-apps/plugin-opener').then((m) => m.openUrl(TOKEN_PAGE))}>
              {tx('建立權杖')}
            </button>
            <button className="btn primary" disabled={busy || !token} onClick={() => void save(token)}>
              {busy ? tx('正在確認…') : tx('儲存')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
