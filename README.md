# Ridgefire 2.0: Waterline

A retro, two-player, pass-and-play arcade game. No build step, server-side code or runtime network dependencies.

## Play

Set angle and power, choose a round and fire, or spend the turn driving. Hold the steering buttons, Left/Right or A/D for up to three seconds. End Turn stops driving early. Deep water slows the tracks, and steep drops can damage a tank. Digger and Split each have limited ammo. Rematches keep score and alternate the starting player.

The widescreen arena has destructible ground, seeded lakes and passing showers. Fluid splashes, spills through broken banks and collects in craters. Rain adds liquid to the same simulation. Wind bends the arcade shots and carries their trails; high clouds respond more slowly, while low mist and impact vapour flow around the terrain. Damaged tanks shed chips, and the winner is shown once the wreckage has settled.

## Run locally

From the checkout, run `python3 -m http.server 8002 --bind 127.0.0.1` and visit `http://127.0.0.1:8002/?seed=42` for a repeatable map. Wait a few seconds for the first shower. With the default round, try 54° at 42% to hit the water, or 54° at 80% to see Player 2 shed chips. The Fullscreen button is available in supporting browsers.

Run `node --test tests/*.test.mjs` (Node 20+). Bump the cache key in `sw.js` when changing cached assets.

## Hosting

Serve the repository root as a static site. The files use relative URLs and include `.nojekyll` for branch-based GitHub Pages. HTTPS or localhost is required for service-worker caching and supported install options.

## Simulation

Waterline adapts Sloshbox’s PIC/FLIP liquid solver and liquid-only impulse effect (see `sloshbox/REFERENCES.md` and `sloshbox/LICENSE-reference.txt`). The visual vapour uses a CPU adaptation of Sloshbox Hot Drop’s airflow approach. Water, vapour, particles and the procedural sky are composited in Canvas 2D; WebGPU is not required.
