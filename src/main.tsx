import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {TranslationProvider} from './utils/i18n';

createRoot(document.getElementById('root')!).render(
  <TranslationProvider>
    <App />
  </TranslationProvider>
);

if (typeof window !== 'undefined' && 'serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

