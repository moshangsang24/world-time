import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { WindowApp } from './WindowApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WindowApp />
  </StrictMode>
);
