import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { isTauri } from './lib/platform';
// LXGW WenKai Mono TC, bundled so it works offline (only the weights the app uses).
import '@fontsource/lxgw-wenkai-mono-tc/400.css';
import '@fontsource/lxgw-wenkai-mono-tc/700.css';
import './styles/app.css';
import { initNativeInsets } from './lib/insets';
import { HAS_FONT_KEY, loadCustomFont } from './lib/customFont';

initNativeInsets();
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

// The web build caches its shell so it opens without a network connection.
if (import.meta.env.PROD && !isTauri() && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* offline shell is optional */
    });
  });
}
