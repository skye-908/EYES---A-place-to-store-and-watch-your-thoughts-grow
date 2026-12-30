// 版本記錄: a page's earlier states (kept on this device, see db/versions.ts),
// each shown as it was, and put back with 還原此版本 (the page as it is now is
// kept first, so a restore can itself be undone).
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import type { Block, PageVersion } from '../db/schema';
import { db } from '../db/db';
import { updateObject } from '../db/repo';
import { listVersions, saveVersion } from '../db/versions';
import { allBlocks, blockPlain } from '../lib/blocks';
import { mapText, readMap } from '../lib/map';
import { appConfirm } from './dialogs';
import { Modal, formatDate, relativeTime } from './common';
import { useUI } from '../state/ui';
import { tx } from '../i18n';

const useVersionDialog = create<{ objectId: string | null }>(() => ({ objectId: null }));
export const openVersionHistory = (objectId: string) => useVersionDialog.setState({ objectId });

const REASON: Record<PageVersion['reason'], string> = {
  edit: tx('編輯前'),
  sync: tx('同步前（其他裝置的修改）'),
  restore: tx('還原前'),
  template: tx('範本同步前'),
  repair: tx('自動清理前'),
};

/** Rendered once in the app. */
export function VersionHistoryHost() {
  const objectId = useVersionDialog((s) => s.objectId);
  if (!objectId) return null;
  return <VersionHistory key={objectId} objectId={objectId} onClose={() => useVersionDialog.setState({ objectId: null })} />;
}

function VersionHistory({ objectId, onClose }: { objectId: string; onClose: () => void }) {
  const showToast = useUI((s) => s.showToast);
  const [versions, setVersions] = useState<PageVersion[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => {
    void listVersions(objectId).then((v) => {
      setVersions(v);
      setSel(v[0]?.id ?? null);
    });
  }, [objectId]);
  const v = versions?.find((x) => x.id === sel) ?? null;

  const restore = async (ver: PageVersion) => {
    const when = formatDate(ver.at, true);
    if (!(await appConfirm(tx('把頁面還原成 {0} 的版本？目前的內容會先存進版本記錄，之後也能再還原回來。', when), { ok: tx('還原') }))) return;
    const cur = await db.objects.get(objectId);
    if (!cur) return;
    await saveVersion(cur, 'restore');
    await updateObject(objectId, { name: ver.name, icon: ver.icon, blocks: structuredClone(ver.blocks), relations: { ...cur.relations, ...ver.relations }, ...ver.map });
    showToast(tx('已還原到 {0} 的版本', when));
    onClose();
  };

  return (
    <Modal title={tx('版本記錄')} onClose={onClose} wide>
      <div className="versions">
        {versions === null ? (
          <div className="menu-empty">{tx('載入中…')}</div>
        ) : versions.length === 0 ? (
          <div className="menu-empty">{tx('還沒有記錄。編輯這個頁面後，之前的版本會保存在這台裝置上（每 10 分鐘最多一個，最多 50 個）。')}</div>
        ) : (
          <>
            <div className="versions-list" role="listbox" aria-label={tx('版本')}>
              {versions.map((x) => (
                <button key={x.id} role="option" aria-selected={x.id === sel} className={`version-item ${x.id === sel ? 'on' : ''}`} onClick={() => setSel(x.id)}>
                  <span className="version-when">{formatDate(x.at, true)}</span>
                  <span className="version-meta muted small">
                    {relativeTime(x.at)} · {REASON[x.reason]} · {countChars(x.blocks)} {tx('字')}
                  </span>
                </button>
              ))}
            </div>
            {v && (
              <div className="version-preview" aria-label={tx('版本內容')}>
                <div className="version-preview-head">
                  <h2 className="version-title">
                    {v.icon && !v.icon.startsWith('file:') ? `${v.icon} ` : ''}
                    {v.name || tx('未命名')}
                  </h2>
                  <button className="btn primary small" onClick={() => void restore(v)}>
                    {tx('還原此版本')}
                  </button>
                </div>
                {v.map && <pre className="vb vb-code vb-map">{mapText(readMap(v.map))}</pre>}
                <VersionBlocks blocks={v.blocks} />
              </div>
            )}
          </>
        )}
        <p className="muted small versions-note">{tx('版本記錄只存在這台裝置上，不會同步。從其他裝置同步過來的修改，在套用前也會先記下原本的內容。')}</p>
      </div>
    </Modal>
  );
}

const countChars = (blocks: Block[]) => allBlocks(blocks).reduce((n, b) => n + blockPlain(b).replace(/\s/g, '').length, 0);

/** A version's blocks, read-only: text as it was written, other blocks named. */
function VersionBlocks({ blocks }: { blocks: Block[] }) {
  const flat = allBlocks(blocks);
  if (!flat.length) return <div className="menu-empty">{tx('（空白頁面）')}</div>;
  return (
    <div className="version-blocks">
      {flat.map((b) => {
        const indent = { paddingLeft: (b.indent ?? 0) * 18 };
        const html = { __html: b.text || '' };
        switch (b.type) {
          case 'h1':
          case 'h2':
          case 'h3':
            return <div key={b.id} className={`vb vb-${b.type}`} style={indent} dangerouslySetInnerHTML={html} />;
          case 'text':
          case 'quote':
          case 'callout':
          case 'toggle':
            return b.text ? <div key={b.id} className={`vb vb-${b.type}`} style={indent} dangerouslySetInnerHTML={html} /> : <div key={b.id} className="vb vb-empty" />;
          case 'bullet':
          case 'numbered':
            return (
              <div key={b.id} className="vb vb-list" style={indent}>
                <span className="vb-mark">•</span>
                <span dangerouslySetInnerHTML={html} />
              </div>
            );
          case 'todo':
            return (
              <div key={b.id} className="vb vb-list" style={indent}>
                <span className="vb-mark">{b.checked ? '☑' : '☐'}</span>
                <span dangerouslySetInnerHTML={html} />
              </div>
            );
          case 'code':
            return (
              <pre key={b.id} className="vb vb-code">
                {b.text}
              </pre>
            );
          case 'divider':
            return <hr key={b.id} className="vb" />;
          case 'columns':
            return null;
          default:
            return (
              <div key={b.id} className="vb vb-other muted small">
                {tx('〔')}{OTHER[b.type] ?? b.type}{tx('〕')}{blockPlain(b) ? ` ${blockPlain(b)}` : ''}
              </div>
            );
        }
      })}
    </div>
  );
}

const OTHER: Partial<Record<Block['type'], string>> = {
  file: tx('檔案／圖片'),
  set: tx('內嵌集合'),
  link: tx('連結'),
  table: tx('表格'),
  bookmark: tx('書籤'),
  embed: tx('嵌入'),
  latex: tx('公式'),
  relation: tx('屬性'),
  progress: tx('數字條'),
  toc: tx('目錄'),
  recent: tx('最近編輯'),
  favorites: tx('我的最愛'),
  activity: tx('編輯紀錄'),
  editTodos: tx('繼續編輯'),
  shared: tx('已分享項目'),
  tasks: tx('任務'),
};
