# Ridgefire
A retro, two-player, pass-and-play artillery game. No dependencies, accounts, backend, or build step.

## Play
Set angle and power, check the wind, and pass the device after each turn. You can also choose **DRIVE** instead of shooting: hold either direction (touch controls or Left/Right and A/D) for up to three seconds. **END TURN** stops the tracks early. Tanks can climb small steps, slow on uphill slopes, and slide or take damage after a steep drop. HE makes a deep crater, Digger blasts a second pocket below the first, and Split breaks into three at the top of its arc. Digger and Split have two shots per player per round. Wind changes between turns. Knock out the other tank to win. Rematches keep score and alternate who starts; reopening the app starts a new session.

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

## Waterline experiment

Two local players, as before. Pick **Drive** to spend your turn moving, or pick a shell and fire. A new map puts one or two seeded lakes between the tanks. Deep water drags on the tracks; getting across depends on the banks and what the previous shots have left behind. A hit in or near a lake throws droplets, and water can flow into a new crater or through a broken bank. Shell wake rings and curling smoke are stylised arcade effects. When a tank breaks apart, the winner is shown after the solid pieces come to rest.

Waterline uses Sloshbox's CPU PIC/FLIP solver and its liquid-only burst effect (vendored from ba22fa2; see sloshbox/REFERENCES.md and LICENSE-reference.txt). The adapter maps the destructible battlefield into the same liquid grid, including vertical walls and openings. It seeds only the lakes, not the entire scene. The smoke and air wake are still stylised effects. Canvas 2D is used to composite the water over the arcade scene; WebGPU is not required.

No build step or runtime network dependency. From this checkout, run python3 -m http.server 8002 --bind 127.0.0.1, then open http://127.0.0.1:8002/. Add ?seed=42 to replay the same map. Run the tests with node --test tests/*.test.mjs.

The Waterline water tuning uses stronger gravity and less damping than the reference tank at this game scale. The thinner leading edge is a rendering change. An impact close to the water surface also emits a separate pixel spray layer; these short-lived droplets are visual and do not change the water stored in the fluid solver. On seed 42, fire the default round at 54° and 42% to compare splashes.

The fullscreen layout only shows the game and its controls. Click Fullscreen to hide supported browser chrome, or use the browser's own fullscreen command when embedded. The battlefield is 1272 × 512 (32.5% wider than 960 × 512); the liquid grid is extended sideways at the same cell size.
