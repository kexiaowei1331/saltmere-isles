# Saltmere Isles

[![make.fun · best-open-world-game-20261224-0000](https://make.fun/badge/best-open-world-game-20261224-0000.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)
[![rank](https://make.fun/badge/best-open-world-game-20261224-0000/kexiaowei1331/saltmere-isles/rank.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)
[![reward](https://make.fun/badge/best-open-world-game-20261224-0000/kexiaowei1331/saltmere-isles/reward.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)

An open world in one browser tab, built for the make.fun "Make the
best open world game" bounty. A storm makes landfall on the little
isle of Saltmere in eight minutes, and its beacon has gone dark.
You are Wren, a tide-runner: cross the island on foot, recover the
five scattered tide crystals, and light the beacon before the
weather arrives.

## The island

- **Five landmarks, one gold route** — Saltmere Harbour, Market
  Village, Windmill Farm, the Sunken Temple and Lighthouse Hill,
  linked by a dirt road you can follow on foot and a dotted gold
  line on the minimap. Walking into a place discovers it.
- **A map that is always on screen** — corner minimap with route,
  landmarks, crystal diamonds and your heading; press M for the
  full chart with names. A compass strip runs across the top.
- **Four islanders** — Fisher Bram, Mira the Merchant, Miller Tomas
  and Keeper Ana explain the route in character, and their lines
  change once their local crystal is home.
- **A living sky** — a full day-night cycle in sixteen minutes,
  dawn and dusk colours, stars, a turning windmill, bobbing boats,
  and rain squalls that grow as the storm nears.
- **Storm-wisps** nest at the temple and along the road; they chase
  after dark and in rain. Swing your lantern (F) to banish them.
- **Win and lose** — set all five crystals in the altar and the
  beacon wakes with rotating beams; run out of health or time and
  Saltmere weathers the night the hard way.

## Play

Open `game/index.html` in a desktop browser — or `node serve.ts`
and visit http://localhost:8080. No network, no build step, no
assets, no engine: the island is a few thousand hand-projected
polygons, and every sound (surf, wind, bells, thunder) is
synthesized with WebAudio. The world grows from one seed, so every
run builds exactly the same island.

- `WASD` walk · drag mouse to look · wheel zoom
- `Shift` sprint · `Space` jump · `E` talk / use · `F` swing lantern
- `M` map · `P`/`Esc` pause · arrow keys / `Q` turn the camera
- Screenshot states: `?shot=cover`, `?shot=map`, `?shot=temple`,
  `?shot=beacon` · headless quest check: `?autotest`

## Layout

- `main.ts` — Node 22, standard library only; copies `game/` and
  `screenshots/` to `/output` and writes `dossier.json`
- `vendor/makefun-game.ts` — make.fun kit library, unmodified
- `game/index.html` + `game/style.css` — HUD shell: quest tracker,
  minimap, storm clock, vitals, dialogue, title card
- `game/src/world.js` — terrain, landmarks, gold route, islanders
- `game/src/render.js` — software 3D renderer, sky, lighting, fog
- `game/src/hud.js` — minimap, full chart, compass
- `game/src/audio.js` — synthesized surf, wind, bells and thunder
- `game/src/rng.js` — seeded randomness; no `Math.random` anywhere
- `game/src/main.js` — movement, quests, wisps, win/lose, autotest
- `screenshots/` — 1280×720 screenshots, first by name is the cover

MIT licensed.
