// Settings › 匯入與匯出: other apps' exports in, a space out to them, and EYES's own backups.
import { useState } from 'react';
import { exportBackup, importBackup, parseBackup } from '../db/backup';
import type { ExportTarget } from '../db/exportSpace';
import { importPureWriter } from '../db/repo';
import { formatSize } from '../lib/files';
import { makeExport } from '../lib/exportZip';
import { notifyDone, notifyProgress } from '../lib/nativeProgress';
import { openBinaryFiles, openTextFile, safeFileName, saveBlob, saveTextFile } from '../lib/platform';
import { navigate } from '../state/router';
import { useSpace } from '../state/space';
import { useUI } from '../state/ui';
import { tx } from '../i18n';
import { formatDate, Icon } from './common';
import { appAlert, appConfirm } from './dialogs';
import { SettingsPage } from './PetSettings';
import { ProgressBar, SpaceImport, type Progress } from './SpaceImport';

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const stamp = () => formatDate(Date.now()).replace(/\//g, '-');

export function Transfer() {
  return (
    <SettingsPage title={tx('匯入與匯出')} up={{ name: 'settings' }} upName={tx('設定')}>
      <section className="settings-card transfer">
        <h2>{tx('從其他 App 匯入')}</h2>
        <SpaceImport source="notion">
          <p>{tx('在 Notion 選「匯出」，格式選 HTML（保留最多：屬性類型、顏色、折疊列表），範圍選「所有內容」並包含子頁面。「Markdown & CSV」格式也可以。下載後直接選擇 .zip 檔。')}</p>
          <p className="muted small">{tx('會建立一個新空間：每個資料庫變成一個類型加一個集合查詢，最上層的頁面放進側邊欄。之後再匯入新的匯出檔會更新同一批頁面，在 EYES 改過的內容會保留。')}</p>
        </SpaceImport>
        <SpaceImport source="anytype">
          <p>{tx('在 Anytype 的空間設定選「匯出」，格式選 Any-Block、檔案格式選 JSON，並勾選包含檔案。然後選擇匯出的 .zip 檔。')}</p>
          <p className="muted small">{tx('會建立一個同名的新空間，連同類型、屬性、集合與側邊欄。之後再匯入同一個空間的新匯出檔會更新同一批物件。')}</p>
        </SpaceImport>
        <PureWriterImport />
        <p className="muted small">{tx('PDF 是匯入到內闕合集裡：打開內闕合集，按「新增」旁的 ⌄，選「從 PDF 匯入條目…」。')}</p>
      </section>
      <ExportCard />
      <BackupCard />
    </SettingsPage>
  );
}

function PureWriterImport() {
  const { space, setSpace } = { ...useSpace(), ...useUI() };
  const showToast = useUI((s) => s.showToast);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [busy, setBusy] = useState(false);
  const pick = async () => {
    const [file] = await openBinaryFiles('any');
    if (!file) return;
    setBusy(true);
    try {
      setProgress({ stage: 'open', percent: 0, detail: '' });
      const { readPureWriter, countOf } = await import('../lib/pureWriter');
      const books = await readPureWriter(new Uint8Array(file.data));
      const n = countOf(books);
      setProgress(null);
      if (!n.books) return void appAlert(tx('這個備份裡沒有書。'));
      if (!(await appConfirm(tx('把 {0} 本書、{1} 卷、{2} 篇文件匯入到空間「{3}」？', n.books, n.volumes, n.docs, space.name), { ok: tx('匯入') }))) return;
      const r = await importPureWriter(space.id, books, (done, total) => setProgress({ stage: 'write', percent: (done / total) * 100, detail: `${done} / ${total}` }));
      setSpace(r.page.spaceId);
      navigate({ name: 'object', id: r.page.id });
      showToast(tx('匯入完成：新增 {0}、更新 {1}、未變 {2}', r.added, r.updated, r.kept));
    } catch (e) {
      void appAlert(tx('匯入失敗：{0}', messageOf(e)));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };
  return (
    <div className="transfer-app">
      <h3>{tx('純純寫作')}</h3>
      <p>{tx('選擇純純寫作的備份檔（.pwb）。會在目前的空間放進一個「純純寫作」頁面，底下照書、卷、文件分層，側邊欄也有同樣的檔案樹。')}</p>
      <p className="muted small">{tx('再匯入一次會更新同一批頁面，不會重複。')}</p>
      <button className="btn" disabled={busy} onClick={() => void pick()}>
        <Icon name="restore" /> {busy ? tx('讀取中…') : tx('選擇純純寫作備份檔…')}
      </button>
      {progress && <ProgressBar progress={progress} />}
    </div>
  );
}

const TARGETS: [ExportTarget, string][] = [
  ['anytype', 'Anytype'],
  ['notion', 'Notion'],
];

function ExportCard() {
  const { space } = useSpace();
  const showToast = useUI((s) => s.showToast);
  const [withFiles, setWithFiles] = useState(true);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [notes, setNotes] = useState<{ app: string; list: { text: string; count: number }[] } | null>(null);

  const run = async (target: ExportTarget, app: string) => {
    const title = tx('匯出到 {0}', app);
    const show = (percent: number, detail: string) => {
      setProgress({ stage: 'export', percent, detail });
      notifyProgress(title, `${Math.round(percent)}%`, percent);
    };
    setNotes(null);
    show(0, '');
    try {
      const r = await makeExport(target, space.id, withFiles, (done, total) => show((done / total) * 100, `${done} / ${total}`));
      const ok = await saveBlob(`${safeFileName(space.name)}-${app}-${stamp()}.zip`, r.zip, (done) => show(done * 100, formatSize(r.zip.size * done)));
      const msg = ok ? tx('已匯出 {0} 個頁面、{1} 個檔案', r.pages, r.files) : tx('已取消匯出');
      notifyDone(title, msg);
      showToast(msg);
      if (ok && r.notes.length) setNotes({ app, list: r.notes });
    } catch (e) {
      notifyDone(title, tx('匯出失敗：{0}', messageOf(e)));
      void appAlert(tx('匯出失敗：{0}', messageOf(e)));
    } finally {
      setProgress(null);
    }
  };

  return (
    <section className="settings-card transfer">
      <h2>{tx('匯出到其他 App')}</h2>
      <p>{tx('把目前的空間「{0}」匯出成一個 .zip 檔。', space.name)}</p>
      <label className="check-line">
        <input type="checkbox" checked={withFiles} onChange={(e) => setWithFiles(e.target.checked)} /> {tx('包含圖片與檔案')}
      </label>
      <div className="row gap wrap">
        {TARGETS.map(([target, app]) => (
          <button key={target} className="btn" disabled={!!progress} onClick={() => void run(target, app)}>
            <Icon name="export" /> {tx('匯出到 {0}…', app)}
          </button>
        ))}
      </div>
      {progress && <ProgressBar progress={progress} />}
      {notes && (
        <details className="import-notes" open>
          <summary>{tx('{0} 沒有對應、改用其他方式匯出的地方', notes.app)}</summary>
          <ul>
            {notes.list.map((n) => (
              <li key={n.text}>
                {n.text}
                {n.count > 1 && <span className="muted"> ×{n.count}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="muted small">
        <b>Anytype</b>{tx('：在 Anytype 選「匯入」›「Any-Block」，再選擇這個 .zip。頁面、類型、屬性、集合與檢視都會保留；側邊欄不會，因為 Anytype 不匯入它。')}
      </p>
      <p className="muted small">
        <b>Notion</b>{tx('：在 Notion 選「匯入」›「ZIP」。頁面保持分層，有屬性的類型變成資料庫（CSV）。關聯會變成文字，檢視與篩選不會保留，這是 Notion 匯入的限制。')}
      </p>
    </section>
  );
}

function BackupCard() {
  const { space } = useSpace();
  const showToast = useUI((s) => s.showToast);
  const [busy, setBusy] = useState(false);

  const doExport = async (all: boolean, withFiles = true) => {
    try {
      showToast(tx('正在準備備份…'));
      const data = await exportBackup(all ? undefined : space.id, withFiles);
      let shown = -1;
      const ok = await saveTextFile(`EYES-${all ? tx('全部') : space.name}${withFiles ? '' : tx('-不含圖片')}-${stamp()}.json`, JSON.stringify(data), 'json', (done) => {
        const pct = Math.floor(done * 10) * 10;
        if (pct !== shown && pct < 100) showToast(tx('正在匯出備份… {0}%', pct));
        shown = pct;
      });
      if (ok) showToast(tx('備份已匯出'));
    } catch (e) {
      void appAlert(tx('匯出失敗：{0}', messageOf(e)));
    }
  };

  const doImport = async () => {
    setBusy(true);
    try {
      const text = await openTextFile('json');
      if (!text) return;
      const stats = await importBackup(parseBackup(text));
      showToast(tx('合併完成：新增 {0}、更新 {1}、略過 {2}', stats.added, stats.updated, stats.skipped));
    } catch (e) {
      void appAlert(tx('匯入失敗：{0}', messageOf(e)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="settings-card">
      <h2>{tx('EYES 備份')}</h2>
      <div className="row gap wrap">
        <button className="btn" onClick={() => void doExport(false)}>
          <Icon name="export" /> {tx('匯出此空間')}
        </button>
        <button className="btn" onClick={() => void doExport(false, false)} title={tx('只有文字和結構，檔案小；還原時不會動到已有的圖片')}>
          <Icon name="export" /> {tx('匯出此空間（不含圖片）')}
        </button>
        <button className="btn" onClick={() => void doExport(true)}>
          <Icon name="export" /> {tx('匯出全部')}
        </button>
        <button className="btn primary" disabled={busy} onClick={() => void doImport()}>
          <Icon name="restore" /> {tx('匯入並合併…')}
        </button>
      </div>
      <p className="muted small">
        {tx('匯入會')}<b>{tx('合併')}</b>{tx('而不是覆蓋：每個物件保留最後修改的版本，刪除記錄也會同步。可以用這個方式在電腦與手機之間交換資料（例如透過隨身碟或雲端硬碟資料夾）。')}
      </p>
    </section>
  );
}
