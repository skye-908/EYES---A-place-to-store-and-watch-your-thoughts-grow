// Settings card: bring a space over from Anytype (Any-Block export, JSON).
import { useState } from 'react';
import { formatSize } from '../lib/files';
import { notifyDone, notifyProgress } from '../lib/nativeProgress';
import type { ImportStage, PreparedImport } from '../db/anytypeImport';
import { openBinaryFiles } from '../lib/platform';
import { navigate } from '../state/router';
import { useUI } from '../state/ui';
import { Icon, Modal } from './common';
import { appAlert } from './dialogs';
import { tx } from '../i18n';

const NOTIFY_TITLE = tx('從 Anytype 匯入');
const STAGE_LABEL: Record<ImportStage, string> = { unzip: tx('解壓縮匯出檔'), convert: tx('轉換頁面與區塊'), write: tx('寫入資料庫') };

/** Overall percent for a stage: reading takes the first half of the preparation, converting the rest. */
function overall(stage: ImportStage, done: number, total: number): number {
  const f = total > 0 ? Math.min(1, done / total) : 0;
  if (stage === 'unzip') return f * 50;
  if (stage === 'convert') return 50 + f * 50;
  return f * 100;
}

interface Progress {
  stage: ImportStage | 'open';
  percent: number;
  detail: string;
}

export function AnytypeImportCard() {
  const { showToast, setSpace } = useUI();
  const [stage, setStage] = useState<'idle' | 'reading' | 'writing'>('idle');
  const [preview, setPreview] = useState<PreparedImport | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);

  const onProgress = (st: ImportStage, done: number, total: number) => {
    const percent = overall(st, done, total);
    const detail = st === 'unzip' ? `${formatSize(done)} / ${formatSize(total)}` : `${done} / ${total}`;
    setProgress({ stage: st, percent, detail });
    notifyProgress(NOTIFY_TITLE, `${STAGE_LABEL[st]}… ${Math.round(percent)}%`, percent);
  };

  const pick = async () => {
    try {
      const picked = await openBinaryFiles('any');
      if (!picked.length) return;
      setStage('reading');
      setProgress({ stage: 'open', percent: 0, detail: '' });
      notifyProgress(NOTIFY_TITLE, tx('讀取匯出檔…'), -1);
      const { prepareAnytypeImport } = await import('../db/anytypeImport');
      const result = await prepareAnytypeImport(picked, onProgress);
      setPreview(result);
      notifyDone(NOTIFY_TITLE, tx('已讀取「{0}」，請回到 EYES 確認匯入', result.space.name));
    } catch (e) {
      notifyDone(NOTIFY_TITLE, tx('無法讀取 Anytype 匯出檔'));
      void appAlert(tx('無法讀取 Anytype 匯出：{0}', e instanceof Error ? e.message : String(e)));
    } finally {
      setStage('idle');
      setProgress(null);
    }
  };

  const confirm = async () => {
    if (!preview) return;
    setStage('writing');
    setProgress({ stage: 'write', percent: 0, detail: '' });
    notifyProgress(NOTIFY_TITLE, `${STAGE_LABEL.write}… 0%`, 0);
    try {
      const stats = await preview.write(onProgress);
      setSpace(preview.space.id);
      setPreview(null);
      navigate({ name: 'home' });
      const msg = tx('已匯入「{0}」：新增 {1}、更新 {2}', preview.space.name, stats.added, stats.updated);
      showToast(msg);
      notifyDone(NOTIFY_TITLE, msg);
    } catch (e) {
      notifyDone(NOTIFY_TITLE, tx('匯入失敗'));
      // The worker is gone after a failed write: start again from the file.
      setPreview(null);
      void appAlert(tx('匯入失敗：{0}\n\n已寫入的部分會保留；再匯入一次同一個檔案即可補齊。', e instanceof Error ? e.message : String(e)));
    } finally {
      setStage('idle');
      setProgress(null);
    }
  };

  const r = preview?.report;
  return (
    <section className="settings-card">
      <h2>{tx('從 Anytype 匯入')}</h2>
      <p>
        {tx('在 Anytype 的空間設定選「匯出」，格式選')} <b>Any-Block</b>{tx('、檔案格式選')} <b>JSON</b>{tx('，並勾選包含檔案。然後在這裡選擇匯出的 .zip 檔（或解壓後的所有 .json 檔）。')}
      </p>
      <p className="muted small">
        {tx('匯入會建立一個同名的新空間，只存在這台裝置。頁面、區塊、類型、關聯、集合查詢與收藏集都會轉過來，每個內嵌集合也會保留自己的檢視和篩選。之後再匯入同一個空間的新匯出檔，會更新同一批物件而不是複製一份。')}
      </p>
      <button className="btn" disabled={stage !== 'idle'} onClick={() => void pick()}>
        <Icon name="restore" /> {stage === 'reading' ? tx('讀取中…') : tx('選擇 Anytype 匯出檔…')}
      </button>
      {stage === 'reading' && progress && <ProgressBar progress={progress} />}

      {preview && r && (
        <Modal title={tx('匯入 Anytype 空間')} onClose={() => {
            if (stage !== 'idle') return;
            preview.cancel();
            setPreview(null);
          }}>
          <p>
            {tx('將匯入到空間「')}<b>{r.spaceName}</b>{tx('」')}
          </p>
          <ul className="import-summary">
            <li>{r.objects} {tx('個物件（其中')} {r.sets} {tx('個集合查詢、')}{r.collections} {tx('個收藏集）')}</li>
            <li>{r.inlineViews} {tx('個內嵌集合帶有自己的檢視與篩選')}</li>
            <li>
              {r.types} {tx('個自訂類型、')}{r.relations} {tx('個自訂關聯')}
            </li>
            <li>
              {r.files} {tx('個檔案（')}{formatSize(r.filesBytes)}{tx('）')}
              {r.missingFiles > 0 && <span className="warn-text">{tx('，')}{r.missingFiles} {tx('個檔案不在匯出檔中')}</span>}
            </li>
          </ul>
          {r.notes.length > 0 && (
            <details className="import-notes">
              <summary>{tx('無法完全對應的地方（')}{r.notes.reduce((a, n) => a + n.count, 0)}{tx('）')}</summary>
              <ul>
                {r.notes.map((n) => (
                  <li key={n.text}>
                    {n.text}
                    {n.count > 1 && <span className="muted"> ×{n.count}</span>}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {stage === 'writing' && progress && <ProgressBar progress={progress} />}
          {r.missingFiles > 0 && <p className="muted small">{tx('缺少的檔案通常是匯出時沒有勾選「包含檔案」。可以重新匯出後再匯入一次，已匯入的內容會被更新。')}</p>}
          <div className="row gap end">
            <button
              className="btn"
              disabled={stage !== 'idle'}
              onClick={() => {
                preview.cancel();
                setPreview(null);
              }}
            >
              {tx('取消')}
            </button>
            <button className="btn primary" disabled={stage !== 'idle'} onClick={() => void confirm()}>
              {stage === 'writing' ? tx('匯入中…') : tx('匯入')}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function ProgressBar({ progress }: { progress: Progress }) {
  const label = progress.stage === 'open' ? tx('開啟檔案') : STAGE_LABEL[progress.stage];
  const pct = Math.round(progress.percent);
  return (
    <div className="import-progress" role="progressbar" aria-label={tx('匯入進度')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <div className="import-progress-head">
        <span>{label}…</span>
        <span className="muted">
          {progress.detail && `${progress.detail} · `}
          {pct}%
        </span>
      </div>
      <div className="import-progress-track">
        <div className="import-progress-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
