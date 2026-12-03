import './ui/styles.css';
import { startApp } from './ui/app';

const app = startApp(document.getElementById('app')!);

// Offline use: the service worker keeps a copy of the app, the sound sets, and the encoders after the first visit.
// It needs a web server (http or https); the single-file build works offline anyway.
if (!__SINGLE_FILE__ && import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    const sw = navigator.serviceWorker;
    // The page was served from the stored copy, so a newer version can only arrive in the background.
    // When it takes over: reload at once if nothing has been loaded yet, otherwise offer a reload.
    // The first take-over on a first visit is not an update: the page is already the newest version.
    let controlled = !!sw.controller;
    let reloading = false;
    sw.addEventListener('controllerchange', () => {
      if (!controlled) {
        controlled = true;
        return;
      }
      if (reloading) return;
      if (app.hasData()) app.showUpdateNotice();
      else {
        reloading = true;
        location.reload();
      }
    });
    sw.register('./sw.js', { updateViaCache: 'none' }).then(
      (reg) => {
        // An installed app may stay open for days: look for a new version whenever it comes back into view.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      },
      () => {
        /* Without a service worker the app still works online. */
      },
    );
  });
}
