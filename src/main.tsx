import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { isTauri } from './lib/platform';
// LXGW WenKai Mono TC, bundled so it works offline (only the weights the app uses).
import '@fontsource/lxgw-wenkai-mono-tc/400.css';
import '@fontsource/lxgw-wenkai-mono-tc/700.css';
import './styles/app.css';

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
