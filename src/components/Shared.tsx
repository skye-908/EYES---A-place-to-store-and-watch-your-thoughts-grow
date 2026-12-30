// 已分享項目: what was shared to EYES from other apps. A tool of the home page with a page
// of its own, like 繼續編輯 (not an object: nothing can link to it). Each item is a page.
import { useEffect, useMemo } from 'react';
import { setArchived, updateObject } from '../db/repo';
import type { EyesObject } from '../db/schema';
import { createShared, sharedAt, takeOffShared } from '../db/shared';
import { allBlocks } from '../lib/blocks';
import { fileKind } from '../lib/files';
import { htmlToText } from '../lib/sanitize';
import { savedLine } from '../lib/petSays';
import { hasQuick, keysText, useQuick } from '../lib/quick';
import { onShares } from '../lib/share';
import { navigate } from '../state/router';
import { useSpace } from '../state/space';
import { useUI } from '../state/ui';
import { EmoText, Icon, MenuList, ObjIcon, Popover, relativeTime, usePopover } from './common';
import { appPrompt } from './dialogs';
import { openProps } from './ObjectOpen';
import { Arrive } from './motion';
import { petSay } from './Pet';
import { TopBar } from './TopBar';
import { useFile } from './useFile';
import { tx } from '../i18n';

const HOME_ITEMS = 5;
const openShared = () => navigate({ name: 'shared' });

function useSharedItems(): EyesObject[] {
  const { all } = useSpace();
  return useMemo(() => all.filter((o) => sharedAt(o) && !o.isArchived && !o.isTemplate).sort((a, b) => sharedAt(b) - sharedAt(a)), [all]);
}

/** Takes what Android passes on, into the space that is open. Rendered once by the app shell. */
export function ShareReceiver() {
  const spaceId = useSpace().space.id;
  useEffect(
    () =>
      onShares(
        async (s) => {
          const name = await createShared(spaceId, s);
          openShared();
          // (The 桌寵 says it, where there is one; what is missing is said in any case.)
          if (name && petSay(savedLine(name)) && !s.skipped) return;
          useUI.getState().showToast(s.skipped ? tx('已存到「已分享項目」，{0} 個檔案讀不到或太大（上限 100 MB）', s.skipped) : tx('已存到「已分享項目」'));
        },
        () => useUI.getState().showToast(tx('分享的內容沒有存成功，下次開啟時會再試')),
      ),
    [spaceId],
  );
  return null;
}

function Row({ obj }: { obj: EyesObject }) {
  const ctx = useSpace();
  const menu = usePopover();
  const showToast = useUI((s) => s.showToast);
  const blocks = allBlocks(obj.blocks);
  const files = blocks.filter((b) => b.type === 'file' && b.fileId);
  const { file, url } = useFile(files[0]?.fileId);
  const link = blocks.find((b) => b.type === 'bookmark')?.url;
  const text = blocks.map((b) => (b.type === 'text' ? htmlToText(b.text).trim() : '')).find((t) => t && t !== obj.name);
  const about = link ? link.replace(/^https?:\/\/(www\.)?/, '').split(/[/?#]/)[0] : (text ?? (files.length > 1 ? tx('{0} 個檔案', files.length) : ''));
  const name = obj.name || tx('未命名');
  return (
    <div className="shared-item" role="listitem">
      <button className="shared-open" {...openProps(obj.id)}>
        <span className="shared-thumb">
          {file && url && fileKind(file.mime) === 'image' ? <img src={url} alt="" /> : <ObjIcon obj={obj} type={ctx.typeOf(obj)} size={22} />}
        </span>
        <span className="shared-text">
          <span className="shared-name ellipsis">{name}</span>
          <span className="shared-about ellipsis">{[about, relativeTime(sharedAt(obj))].filter(Boolean).join(' · ')}</span>
        </span>
      </button>
      <button className="icon-btn small" aria-label={tx('{0} 的選單', name)} onClick={menu.open}>
        <Icon name="more" size={16} />
      </button>
      {menu.anchor && (
        <Popover anchor={menu.anchor} onClose={menu.close} width={230}>
          <MenuList
            onClose={menu.close}
            items={[
              {
                label: tx('重新命名'),
                icon: 'edit',
                onClick: () =>
                  void appPrompt(tx('新的名稱'), obj.name, { title: tx('重新命名') }).then((n) => {
                    if (n?.trim()) void updateObject(obj.id, { name: n.trim() });
                  }),
              },
              {
                label: tx('從這裡移除（保留頁面）'),
                icon: 'check',
                onClick: () => void takeOffShared(obj.id).then(() => showToast(tx('已從「已分享項目」移除，頁面還在'))),
              },
              { label: tx('移到垃圾桶'), icon: 'bin', danger: true, onClick: () => void setArchived([obj.id], true).then(() => showToast(tx('已移到垃圾桶'))) },
            ]}
          />
        </Popover>
      )}
    </div>
  );
}

function Empty() {
  const { on, keys } = useQuick();
  return (
    <div className="menu-empty">
      {hasQuick() && on ? tx('還沒有任何項目。在任何程式裡按 {0} 快速記錄，或從手機分享到 EYES，就會出現在這裡。', keysText(keys)) : tx('還沒有分享任何項目。在手機的其他 App 按「分享」，選 EYES，就會出現在這裡。')}
    </div>
  );
}

/** The home page's card. */
export function SharedSection() {
  const items = useSharedItems();
  return (
    <section className="edit-todos-section shared-section" aria-label={tx('已分享項目')}>
      <div className="edit-todos-head">
        <button className="edit-todos-title" onClick={openShared} title={tx('打開已分享項目')}>
          <EmoText text={tx('📥 已分享項目')} />
        </button>
        <span className={`edit-todos-count ${items.length ? '' : 'none'}`}>{items.length}</span>
      </div>
      {!items.length && <Empty />}
      <div role="list">
        {items.slice(0, HOME_ITEMS).map((o) => (
          <Row key={o.id} obj={o} />
        ))}
      </div>
      {items.length > HOME_ITEMS && (
        <button className="btn small ghost edit-todos-more" onClick={openShared}>
          {tx('顯示更多（還有 {0} 個）', items.length - HOME_ITEMS)}
        </button>
      )}
    </section>
  );
}

/** The 已分享項目 page. */
export function SharedPage() {
  const items = useSharedItems();
  return (
    <div className="main">
      <TopBar title={tx('已分享項目')} />
      <div className="page-scroll">
        <div className="page-inner narrow shared-page">
          <h1 className="page-title">
            <EmoText text={tx('📥 已分享項目')} />
          </h1>
          {items.length ? <p className="muted">{tx('從其他 App 分享來的內容，以及快速記錄。每一項都是一個頁面，整理好後可以從這裡移除，頁面會保留。')}</p> : <Empty />}
          <Arrive className="shared-list">
            <div role="list">
              {items.map((o) => (
                <Row key={o.id} obj={o} />
              ))}
            </div>
          </Arrive>
        </div>
      </div>
    </div>
  );
}
