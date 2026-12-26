import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DeskPet } from './components/DeskPet';
import '@fontsource/lxgw-wenkai-mono-tc/400.css';
import '@fontsource/lxgw-wenkai-mono-tc/700.css';
import './styles/app.css';
import { PhonePet } from './components/PhonePet';
import { loadCustomFont } from './lib/customFont';
import { petHost } from './lib/phonePet';

void loadCustomFont();
// On a phone only the panel: the pet itself is drawn by the app's native side.
const host = petHost();
if (host) document.documentElement.classList.add('phone');
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {host ? <PhonePet host={host} /> : <DeskPet />}
  </StrictMode>,
);
