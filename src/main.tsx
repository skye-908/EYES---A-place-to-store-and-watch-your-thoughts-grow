import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { isTauri } from './lib/platform';
import { backButton } from './state/router';
import { hasPhonePet, leaveToPhone } from './lib/phonePet';
import { motionStyleOf, useUI } from './state/ui';
// LXGW WenKai Mono TC, bundled so it works offline (only the weights the app uses).
import '@fontsource/lxgw-wenkai-mono-tc/400.css';
import '@fontsource/lxgw-wenkai-mono-tc/700.css';
import './styles/app.css';
import './styles/motion.css';
import './styles/writing.css';
import './styles/map.css';
import { watchLeaving } from './components/motion';
import { watchCaret } from './components/writingCaret';
import { watchView } from './lib/view';
import { initNativeInsets } from './lib/insets';
import { HAS_FONT_KEY, loadCustomFont } from './lib/customFont';

initNativeInsets();
watchLeaving();
watchCaret();
watchView();
// The loading screen's words wait for the chosen font (英文字體), so they do not
// change font as it arrives; with no font chosen they show at once.
{
  const ready = () => document.documentElement.classList.add('font-ready');
  let chosen = false;
  try {
    chosen = !!localStorage.getItem(HAS_FONT_KEY);
  } catch {
    /* private mode */
  }
  if (!chosen) ready();
  setTimeout(ready, 1500);
  void loadCustomFont().finally(ready);
}

// Apply the font choice before the first paint, so the page does not change font as it loads.
try {
  document.documentElement.dataset.font = localStorage.getItem('eyes.font') === 'system' ? 'system' : 'wenkai';
  document.documentElement.dataset.motion = localStorage.getItem('eyes.motion') === 'off' ? 'off' : 'auto';
  document.documentElement.dataset.motionStyle = motionStyleOf(localStorage.getItem('eyes.motionStyle'));
  document.documentElement.dataset.headingPanels = localStorage.getItem('eyes.headingPanels') === 'off' ? 'off' : 'on';
  const mark = localStorage.getItem('eyes.headingMark');
  document.documentElement.dataset.headingMark = mark === 'band' || mark === 'off' ? mark : 'marker';
} catch {
  /* private mode */
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Android's back button, handled here rather than by the WebView: the WebView
// skips history entries that were added without a tap (menus, panels, pages
// opened after a moment), so its back jumped past pages to the home page or
// closed the app. Back goes one step back (a panel or selection closes first,
// see state/backClose), to the home page when there is nothing before, and
// closes the app only from the home page.
if (isTauri() && /android/i.test(navigator.userAgent)) {
  void import('@tauri-apps/api/app').then(({ onBackButtonPress, exit }) =>
    onBackButtonPress(() => {
      if (backButton() !== 'exit') return;
      // (The 桌寵 over other apps opens pages here: sooner when the app is still there.)
      const { pet, petDesk } = useUI.getState();
      if (pet && petDesk && hasPhonePet()) leaveToPhone();
      else void exit(0);
    }),
  );
}

// The web build caches its shell so it opens without a network connection.
if (import.meta.env.PROD && !isTauri() && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* offline shell is optional */
    });
  });
}
