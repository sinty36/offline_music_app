'use strict';
const button = document.getElementById('refresh');
const status = document.getElementById('status');
button.addEventListener('click', async () => {
  if (!navigator.onLine) { status.textContent = 'Connect to the internet and try again.'; return; }
  if (!('serviceWorker' in navigator)) { status.textContent = 'This browser does not support offline app updates.'; return; }
  button.disabled = true;
  status.textContent = 'Checking the latest app files…';
  const scope = new URL('./', location.href).href;
  try {
    const response = await fetch('sw.js?check=' + Date.now(), {cache:'no-store'});
    if (!response.ok || !(await response.text()).includes('offline-aero-v5:')) throw new Error('V5 is not deployed yet. Wait for GitHub Pages to finish.');
    const reg = await navigator.serviceWorker.register('sw.js', {scope, updateViaCache:'none'});
    await reg.update();
    const end = Date.now() + 45000;
    const key = 'offline-aero-v5:' + scope;
    let ready = false;
    while (Date.now() < end) {
      if (reg.active?.state === 'activated' && !reg.installing && !reg.waiting && (await caches.keys()).includes(key)) {
        const cache = await caches.open(key);
        if (await cache.match(new URL('index.html',scope))) { ready = true; break; }
      }
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    if (!ready) throw new Error('The update is still downloading. Try again in a moment.');
    status.textContent = 'Aero V5 is ready. Opening the app…';
    location.replace(new URL('./?updated=5', scope));
  } catch (error) {
    status.textContent = error.message + ' Your music has not been erased.';
    button.disabled = false;
  }
});
