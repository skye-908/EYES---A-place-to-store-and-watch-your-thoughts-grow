// The main window's side of the 桌寵 on the desktop: brings it out and keeps its looks in
// step, and opens what it found.
import { useEffect } from 'react';
import { lang, tx } from '../i18n';
import { desk, hasDesk, hear, type DeskGo, type DeskLooks } from '../lib/desk';
import { useUI } from '../state/ui';
import { goTo } from './Pet';

export function DeskPetLink() {
  return hasDesk() ? <Link /> : null;
}

function Link() {
  const out = useUI((s) => s.pet && s.petDesk);
  const { theme, emojiStyle, font, motion, spaceId } = useUI();
  useEffect(() => {
    desk('show', { on: out }).catch((e) => {
      if (!out) return;
      useUI.getState().setPetDesk(false);
      useUI.getState().showToast(tx('桌寵沒辦法到桌面上：{0}', String(e)));
    });
  }, [out]);
  useEffect(() => {
    if (out) void desk('tell', { looks: { theme, emojiStyle, font, motion, spaceId, lang } satisfies DeskLooks }).catch(() => undefined);
  }, [out, theme, emojiStyle, font, motion, spaceId]);
  useEffect(() => {
    // What is typed but not yet written (the same as when a page is left).
    const flush = () => window.dispatchEvent(new Event('pagehide'));
    const off = [
      hear<DeskGo>('desk-go', (to) => {
        // Past the title screen, if it is still there.
        if (document.querySelector('.splash.title')) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        if (to.spaceId && to.spaceId !== useUI.getState().spaceId) useUI.getState().setSpace(to.spaceId);
        goTo(to.id, to.blockId);
      }),
      hear<null>('desk-home', () => useUI.getState().setPetDesk(false)),
      hear<null>('desk-hidden', flush),
      hear<null>('desk-quit', flush),
    ];
    return () => off.forEach((f) => f());
  }, []);
  return null;
}
