# Ridgefire 3.0: Squads

A retro, two-player, pass-and-play arcade game. No build step, server-side code or runtime network dependencies.

## Play

Two players share a device. Each has two tanks and six infantry. Pick any surviving unit in your squad bar, then press **Start Turn** to begin its 30-second clock. Hold ←/→ or A/D to move. Your unit faces the way it moves. Aim and fire once, or choose **End Turn**. The last team standing wins. Units still fully submerged after the turn settles drown. Infantry can hold Down or S to dive while swimming, then release it to rise. Their shared Flamethrower has four short-range bursts per side.

- **Tanks:** HE, Digger and Split. Tracks grind into steep terrain. Tanks lose health while submerged during their driving turn.
- **Infantry:** Grenade, bazooka and rifle. The rifle is selected by default and shows a dashed aim line. Hold into steep soil or loose rubble to dig, or press ↑ or W (or tap **Hop**) to clear a small gap. Grenades bounce on a fuse and bazookas can open cover. Special ammo is shared by each team.
- **Battlefield:** **New map** rolls a different wide battlefield with hills, a lake and a bridge. Infantry can build destructible shelters and ladders. In Build mode, H extends a ladder up and Shift+H excavates a shaft and extends the ladder down. Glass shatters, walls can be breached, and unsupported sections fall into solid rubble. Rain fills the lake and new pits. The game waits for the impact and any collapse before handing over.
- **Camera:** Drag to pan in either direction or use the **Map** slider to move sideways. Scroll, pinch, or use **− / +** to zoom. **Fit map** (0) shows the whole battlefield. **Follow** (C) resumes tracking the selected unit or a shell in flight.

## Run locally

From the checkout, run `python3 -m http.server 8002 --bind 127.0.0.1` and visit `http://127.0.0.1:8002/?seed=42`. Omit the seed for a random layout, or share a seed to replay the same starting terrain and weather. Run `node --test tests/*.test.mjs` (Node 20+). Bump the cache key in `sw.js` when changing cached assets.

## Hosting

[Play Ridgefire on GitHub Pages](https://ocodia.github.io/Ridgefire/).

Serve the repository root as a static site. The files use relative URLs and include `.nojekyll` for branch-based GitHub Pages. HTTPS or localhost is required for service-worker caching and supported install options.

## Simulation

Waterline adapts Sloshbox’s PIC/FLIP liquid solver and liquid-only impulse effect (see `sloshbox/REFERENCES.md` and `sloshbox/LICENSE-reference.txt`). The visual vapour uses a CPU adaptation of Sloshbox Hot Drop’s airflow approach. Water, vapour, particles and the procedural sky are composited in Canvas 2D; WebGPU is not required.
