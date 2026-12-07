# Ridgefire
A retro, two-player, pass-and-play artillery game. No dependencies, accounts, backend, or build step.

## Play
Set angle and power, check the wind, and pass the device after each shot. HE makes a deep crater, Digger blasts a second pocket below the first, and Split breaks into three at the top of its arc. Digger and Split have two shots per player per round. Wind changes between turns. Knock out the other tank to win. Rematches keep score and alternate who starts; reopening the app starts a new session.

The terrain is a 2D cell grid. An explosion erases cells; ground disconnected from bedrock falls as slabs and settles into the map. Loose pieces bounce, and tanks can slide or take fall damage. This is an arcade simulation.

## Publish on GitHub Pages
1. Extract this ZIP and commit its **contents**, including the empty `.nojekyll` file, to your repository's `main` branch. Put `index.html` at the root.
2. Open **Settings → Pages → Build and deployment**. Choose **Deploy from a branch**, then **main / (root)** and **Save**.
3. Open the URL shown by GitHub Pages once deployment finishes. Assets and the service worker use relative paths, so a Pages project URL such as `https://name.github.io/repo/` works without changes.

[GitHub's publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Install or test
- Open the HTTPS Pages URL once while online. Use **Add to Home Screen** on iPhone (Safari), or **Install app / Add to Home screen** in browsers that support it. After its first successful cache fill, the hosted app can open offline. Installation options are browser-dependent.
- To run locally, start `python3 -m http.server 8000` here, then visit `http://localhost:8000/`. Don't double-click `index.html`: the browser needs HTTP to load modules and a secure context (HTTPS or localhost) for offline caching.
- Run `node --test tests/*.test.mjs` for the physics checks (Node 20+).
- If you change cached assets, bump the cache name in `sw.js`.
