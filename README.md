# Ridgefire 3.0: Squads (playtest)

A retro, two-player, pass-and-play arcade game. No build step, server-side code or runtime network dependencies.

## Play

Two players share a device. Each has two tanks and three infantry. Press **Start Turn** to begin the active unit’s 30-second clock. Hold the arrows or A/D to move, aim, then fire once or choose **End Turn**. Each team cycles through surviving units. The last team standing wins.

- **Tanks:** HE, Digger and Split. Tracks grind into steep terrain. Tanks lose health while submerged during their driving turn.
- **Infantry:** Grenade, bazooka and rifle. Grenades bounce and go off on a fuse, rockets open cover, and rifles fire an arcade burst that chips soil and cover. Special ammo is shared by each team.
- **Battlefield:** One playtest map, with a bridge and a two-storey building. Glass shatters, walls can be breached, and unsupported sections fall into solid rubble. Rain fills the lake and new pits. The game waits for the impact and any collapse before handing over.

## Run locally

From the checkout, run `python3 -m http.server 8002 --bind 127.0.0.1` and visit `http://127.0.0.1:8002/?seed=42`. The terrain is fixed in this playtest; the seed changes the wind and weather. Run `node --test tests/*.test.mjs` (Node 20+). Bump the cache key in `sw.js` when changing cached assets.

## Hosting

Serve the repository root as a static site. The files use relative URLs and include `.nojekyll` for branch-based GitHub Pages. HTTPS or localhost is required for service-worker caching and supported install options.

## Simulation

Waterline adapts Sloshbox’s PIC/FLIP liquid solver and liquid-only impulse effect (see `sloshbox/REFERENCES.md` and `sloshbox/LICENSE-reference.txt`). The visual vapour uses a CPU adaptation of Sloshbox Hot Drop’s airflow approach. Water, vapour, particles and the procedural sky are composited in Canvas 2D; WebGPU is not required.
