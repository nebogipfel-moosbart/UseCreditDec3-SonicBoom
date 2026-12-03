import './ui/styles.css';
import { startApp } from './ui/app';

startApp(document.getElementById('app')!);

// Offline use: the service worker keeps a copy of the app, the sound sets, and the encoders after the first visit.
// It needs a web server (http or https); the single-file build works offline anyway.
if (!__SINGLE_FILE__ && import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* Without a service worker the app still works online. */
    });
  });
}
