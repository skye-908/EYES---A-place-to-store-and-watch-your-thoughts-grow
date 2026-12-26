import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DeskPet } from './components/DeskPet';
import '@fontsource/lxgw-wenkai-mono-tc/400.css';
import '@fontsource/lxgw-wenkai-mono-tc/700.css';
import './styles/app.css';
import { loadCustomFont } from './lib/customFont';

void loadCustomFont();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DeskPet />
  </StrictMode>,
);
