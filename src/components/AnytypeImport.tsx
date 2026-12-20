// Settings card: bring a space over from Anytype (Any-Block export, JSON).
import { useState } from 'react';
import type { Converted } from '../lib/anytype';
import { formatSize } from '../lib/files';
import { openBinaryFiles } from '../lib/platform';
import { navigate } from '../state/router';
import { useUI } from '../state/ui';
import { Icon, Modal } from './common';

export function AnytypeImportCard() {
  const { showToast, setSpace } = useUI();
  const [stage, setStage] = useState<'idle' | 'reading' | 'writing'>('idle');
  const [preview, setPreview] = useState<Converted | null>(null);

  const pick = async () => {
    try {
      const picked = await openBinaryFiles('any');
      if (!picked.length) return;
      setStage('reading');
      const { prepareAnytypeImport } = await import('../db/anytypeImport');
      setPreview(await prepareAnytypeImport(picked));
    } catch (e) {
      alert(`無法讀取 Anytype 匯出：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setStage('idle');
    }
  };

  const confirm = async () => {
    if (!preview) return;
    setStage('writing');
    try {
      const { writeAnytypeImport } = await import('../db/anytypeImport');
      const stats = await writeAnytypeImport(preview);
      setSpace(preview.space.id);
      setPreview(null);
      navigate({ name: 'home' });
      showToast(`已匯入「${preview.space.name}」：新增 ${stats.added}、更新 ${stats.updated}`);
    } catch (e) {
      alert(`匯入失敗：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setStage('idle');
    }
  };

  const r = preview?.report;
  return (
    <section className="settings-card">
      <h2>從 Anytype 匯入</h2>
      <p>
        在 Anytype 的空間設定選「匯出」，格式選 <b>Any-Block</b>、檔案格式選 <b>JSON</b>，並勾選包含檔案。然後在這裡選擇匯出的 .zip 檔（或解壓後的所有 .json 檔）。
      </p>
      <p className="muted small">
        匯入會建立一個同名的新空間，只存在這台裝置。頁面、區塊、類型、關聯、集合查詢與收藏集都會轉過來，每個內嵌集合也會保留自己的檢視和篩選。之後再匯入同一個空間的新匯出檔，會更新同一批物件而不是複製一份。
      </p>
      <button className="btn" disabled={stage !== 'idle'} onClick={() => void pick()}>
        <Icon name="restore" /> {stage === 'reading' ? '讀取中…' : '選擇 Anytype 匯出檔…'}
      </button>

      {preview && r && (
        <Modal title="匯入 Anytype 空間" onClose={() => stage === 'idle' && setPreview(null)}>
          <p>
            將匯入到空間「<b>{r.spaceName}</b>」{preview.space.icon}
          </p>
          <ul className="import-summary">
            <li>{r.objects} 個物件（其中 {r.sets} 個集合查詢、{r.collections} 個收藏集）</li>
            <li>{r.inlineViews} 個內嵌集合帶有自己的檢視與篩選</li>
            <li>
              {r.types} 個自訂類型、{r.relations} 個自訂關聯
            </li>
            <li>
              {r.files} 個檔案（{formatSize(r.filesBytes)}）
              {r.missingFiles > 0 && <span className="warn-text">，{r.missingFiles} 個檔案不在匯出檔中</span>}
            </li>
          </ul>
          {r.notes.length > 0 && (
            <details className="import-notes">
              <summary>無法完全對應的地方（{r.notes.reduce((a, n) => a + n.count, 0)}）</summary>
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
          {r.missingFiles > 0 && <p className="muted small">缺少的檔案通常是匯出時沒有勾選「包含檔案」。可以重新匯出後再匯入一次，已匯入的內容會被更新。</p>}
          <div className="row gap end">
            <button className="btn" disabled={stage !== 'idle'} onClick={() => setPreview(null)}>
              取消
            </button>
            <button className="btn primary" disabled={stage !== 'idle'} onClick={() => void confirm()}>
              {stage === 'writing' ? '匯入中…' : '匯入'}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
