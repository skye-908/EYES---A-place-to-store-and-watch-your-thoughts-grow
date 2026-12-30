// Settings › 匯入與匯出: bring a space over from Anytype (Any-Block, JSON) or Notion (HTML, or Markdown & CSV).
import { useState, type ReactNode } from 'react';
import { formatSize } from '../lib/files';
import { notifyDone, notifyProgress } from '../lib/nativeProgress';
import type { ImportStage, PreparedImport } from '../db/anytypeImport';
import type { ImportSource } from '../lib/anytype.worker';
import { openBinaryFiles } from '../lib/platform';
import { navigate } from '../state/router';
import { useUI } from '../state/ui';
import { Icon, Modal } from './common';
import { appAlert } from './dialogs';
import { tx } from '../i18n';

const STAGE_LABEL: Record<ImportStage, string> = { unzip: tx('解壓縮匯出檔'), convert: tx('轉換頁面與區塊'), write: tx('寫入資料庫') };

/** Overall percent for a stage: reading takes the first half of the preparation, converting the rest. */
function overall(stage: ImportStage, done: number, total: number): number {
  const f = total > 0 ? Math.min(1, done / total) : 0;
  if (stage === 'unzip') return f * 50;
  if (stage === 'convert') return 50 + f * 50;
  return f * 100;
}

export interface Progress {
  stage: ImportStage | 'open' | 'export';
  percent: number;
  detail: string;
}

const APP: Record<ImportSource, string> = { anytype: 'Anytype', notion: 'Notion' };

/** The app a space comes from: how to export there (children), and the file to pick. */
export function SpaceImport({ source, children }: { source: ImportSource; children: ReactNode }) {
  const app = APP[source];
  const NOTIFY_TITLE = tx('從 {0} 匯入', app);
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
      const { prepareImport } = await import('../db/anytypeImport');
      const result = await prepareImport(source, picked, onProgress);
      setPreview(result);
      notifyDone(NOTIFY_TITLE, tx('已讀取「{0}」，請回到 EYES 確認匯入', result.space.name));
    } catch (e) {
      notifyDone(NOTIFY_TITLE, tx('無法讀取 {0} 匯出檔', app));
      void appAlert(tx('無法讀取 {0} 匯出檔：{1}', app, e instanceof Error ? e.message : String(e)));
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
    <div className="transfer-app">
      <h3>{app}</h3>
      {children}
      <button className="btn" disabled={stage !== 'idle'} onClick={() => void pick()}>
        <Icon name="restore" /> {stage === 'reading' ? tx('讀取中…') : tx('選擇 {0} 匯出檔…', app)}
      </button>
      {stage === 'reading' && progress && <ProgressBar progress={progress} />}

      {preview && r && (
        <Modal title={tx('匯入 {0} 空間', app)} onClose={() => {
            if (stage !== 'idle') return;
            preview.cancel();
            setPreview(null);
          }}>
          <p>
            {tx('將匯入到空間「')}<b>{r.spaceName}</b>{tx('」')}
          </p>
          <ul className="import-summary">
            <li>{r.objects} {tx('個物件（其中')} {r.sets} {tx('個集合查詢、')}{r.collections} {tx('個收藏集）')}</li>
            {source === 'anytype' && <li>{r.inlineViews} {tx('個內嵌集合帶有自己的檢視與篩選')}</li>}
            <li>
              {r.types} {tx('個自訂類型、')}{r.relations} {tx('個自訂屬性')}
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
          {r.missingFiles > 0 && source === 'anytype' && <p className="muted small">{tx('缺少的檔案通常是匯出時沒有勾選「包含檔案」。可以重新匯出後再匯入一次，已匯入的內容會被更新。')}</p>}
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
    </div>
  );
}

export function ProgressBar({ progress }: { progress: Progress }) {
  const label = progress.stage === 'open' ? tx('開啟檔案') : progress.stage === 'export' ? tx('匯出') : STAGE_LABEL[progress.stage];
  const pct = Math.round(progress.percent);
  return (
    <div className="import-progress" role="progressbar" aria-label={progress.stage === 'export' ? tx('匯出進度') : tx('匯入進度')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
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
