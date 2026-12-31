// Lull's interface inside Spotify. Order matters: boot (window.lull + the host page) runs first.
import './boot';
import React from 'react';
import { createRoot } from 'react-dom/client';
import '@lull/styles/global.css';
import App from '@lull/App';
import { ErrorBoundary } from '@lull/components/ErrorBoundary';
import { loadMedia } from './media';
import { startPlayerBridge } from './player';
import { startZoom } from './zoom';
import { startLayout } from './layout';
import { startSideButtons } from './sideButtons';
import { startResume } from './resume';
import { startSmoothFade } from './smoothFade';
import { ready } from './spotify/platform';
import { useNowPlaying, usePlayer, useSettings, useUI } from '@lull/store';

window.addEventListener('error', (e) => window.lull?.app.log('window.error', e.message, e.filename, e.lineno));
window.addEventListener('unhandledrejection', (e) => window.lull?.app.log('unhandledrejection', String(e.reason)));

startPlayerBridge();
startZoom();
startLayout();
startSideButtons();
startResume();
startSmoothFade();
// for DevTools (lull debug): window.__lull = { P, usePlayer, useSettings, useNowPlaying, useUI }
ready.then((P) => { (window as unknown as Record<string, unknown>).__lull = { P, usePlayer, useSettings, useNowPlaying, useUI }; }).catch(() => {});

loadMedia().finally(() => {
  createRoot(document.getElementById('lull-root')!).render(
    <React.StrictMode>
      <ErrorBoundary name="app">
        <App />
      </ErrorBoundary>
    </React.StrictMode>,
  );
});
