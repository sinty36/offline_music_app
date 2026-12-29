# OFFLINE

A personal music player that works without internet. Songs stay on each device and are never uploaded.
No build step and no server: these files are the whole app.

## Put it online (GitHub Pages, about 5 minutes)

1. Create a **public** repository, for example `offline`.
2. In the unzipped `offline` folder:

       git init -b main
       git add -A
       git commit -m "OFFLINE v1"
       git remote add origin https://github.com/YOUR-NAME/offline.git
       git push -u origin main

3. On GitHub: **Settings > Pages > Deploy from a branch > main, / (root) > Save**.
4. After a minute or two the app is at `https://YOUR-NAME.github.io/offline/`.

## Install

- **iPhone:** open the address in Safari, tap Share, then **Add to Home Screen**.
  Add songs inside the installed app. Songs added in Safari do not carry over.
- **Android / Windows / Mac (Chrome or Edge):** use the Install button or the icon in the address bar.

Open the installed app once while online so it can save itself for offline use.

## iPhone test list

Do these with the installed app and at least three songs:

1. Play a song, lock the phone, and wait for it to move to the next song by itself.
2. Still locked: use pause, next and previous on the lock screen.
3. Switch to another app; the music should continue.
4. Turn on airplane mode, close OFFLINE completely, reopen it and press play.
5. Leave it locked through 5 or more songs.

## Updating

After changing any file, raise `VERSION` in `sw.js` (`offline-v1` to `offline-v2`), then push.

## Not built yet

Email sign-in and syncing playlists and song info between devices.

## Credits

lamejs (LGPL-3.0), Lucide icons (ISC), Inter font (OFL). Licences are in `vendor/`.
