// main.js — Saltmere Isles game logic.
//
// You are Wren, a tide-runner. A storm makes landfall in eight
// minutes; the beacon that would turn it aside is dark because its
// five tide crystals were scattered across the island. Cross the
// isle on foot along the gold road, talk to the islanders, recover
// the crystals from harbour, village, farm, temple and lighthouse
// hill, and set them in Keeper Ana's altar. Storm-wisps, nightfall
// and rain squalls all argue otherwise.
//
// States: title -> playing <-> dialogue / map / paused -> won|lost.
// Everything renders through render.js; maps through hud.js; sound
// through audio.js. ?shot=cover|map|temple|beacon stages the four
// screenshots, ?autotest plays the quest headlessly and reports.

import { createAudio } from './audio.js';
import {
  compassOffset, compassTapeHtml, drawMap, formatClock, formatCountdown,
} from './hud.js';
import { angleDelta, clamp, distance2d, forkRng, lerp } from './rng.js';
import { createRenderer } from './render.js';
import {
  ISLANDERS, PLACES, SPAWN, WISP_NESTS, heightAt, placeById,
} from './world.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const renderer = createRenderer(canvas);
const audio = createAudio();

const STORM_SECONDS = 480;
const DAY_SECONDS_PER_HOUR = 40;

const state = {
  mode: 'title', // title | playing | dialogue | map | paused | won | lost
  time: 0,
  hour: 9.5,
  rain: 0,
  stormLeft: STORM_SECONDS,
  crystalsHeld: 0,
  beaconLit: false,
  discovered: new Set(['harbour']),
  talked: new Set(),
  hurtCooldown: 0,
  lastHurtAt: -99,
  thunderAt: 0,
  toastUntil: 0,
  player: {
    x: SPAWN.x, z: SPAWN.z, y: 0, vy: 0,
    yaw: SPAWN.yaw, walkPhase: 0, moving: false, attack: 0,
    health: 100, stamina: 100, grounded: true,
  },
  camera: { yaw: SPAWN.yaw, pitch: 0.34, dist: 12.5 },
  crystals: PLACES.map((p) => ({
    place: p.id, x: p.crystal.x, z: p.crystal.z, taken: false,
  })),
  islanders: ISLANDERS.map((n) => ({ ...n, yaw: n.turn })),
  wisps: [],
  dialogue: null,
  prompt: '',
  frozen: false, // staged screenshot: world holds still
};

{
  const rng = forkRng('wisps');
  for (const nest of WISP_NESTS) {
    for (let i = 0; i < nest.count; i += 1) {
      state.wisps.push({
        homeX: nest.x + (rng() - 0.5) * 8,
        homeZ: nest.z + (rng() - 0.5) * 8,
        x: nest.x, z: nest.z,
        phase: rng() * Math.PI * 2,
        hp: 2, alive: true, touchCooldown: 0,
      });
    }
  }
}
state.player.y = heightAt(state.player.x, state.player.z);

// ---------------------------------------------------------------- input
const keys = new Set();
let dragging = false;
let lastPointer = null;

window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
    event.preventDefault();
  }
  if (event.repeat) return;
  keys.add(key);
  audio.unlock();
  if (key === 'e') interact();
  if (key === 'f') swingLantern();
  if (key === 'm') toggleMap();
  if (key === 'p' || key === 'escape') togglePause();
  if (key === ' ' && state.mode === 'playing') jump();
  if (key === 'enter' && state.mode !== 'playing') overlayAction();
});
window.addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));

canvas.addEventListener('pointerdown', (event) => {
  dragging = true;
  lastPointer = [event.clientX, event.clientY];
  canvas.setPointerCapture(event.pointerId);
  audio.unlock();
});
canvas.addEventListener('pointermove', (event) => {
  if (!dragging || !lastPointer) return;
  const dx = event.clientX - lastPointer[0];
  const dy = event.clientY - lastPointer[1];
  lastPointer = [event.clientX, event.clientY];
  state.camera.yaw -= dx * 0.0052;
  state.camera.pitch = clamp(state.camera.pitch + dy * 0.004, 0.08, 1.15);
});
canvas.addEventListener('pointerup', () => { dragging = false; });
canvas.addEventListener('wheel', (event) => {
  event.preventDefault();
  state.camera.dist = clamp(state.camera.dist + Math.sign(event.deltaY) * 1.4, 7, 22);
}, { passive: false });

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- helpers
function nearestCrystal() {
  let best = null;
  let bestD = Infinity;
  for (const crystal of state.crystals) {
    if (crystal.taken) continue;
    const d = distance2d(state.player.x, state.player.z, crystal.x, crystal.z);
    if (d < bestD) { bestD = d; best = crystal; }
  }
  return best ? { crystal: best, distance: bestD } : null;
}

function objectiveTarget() {
  if (state.crystalsHeld >= 5) return { x: 34, z: -64 };
  const near = nearestCrystal();
  return near ? { x: near.crystal.x, z: near.crystal.z } : null;
}

function questStepText() {
  if (state.beaconLit) return 'The beacon burns. The storm turns aside.';
  if (state.mode === 'won') return 'The beacon burns. The storm turns aside.';
  if (state.crystalsHeld >= 5) {
    return 'All five crystals recovered — set them in the altar on Lighthouse Hill.';
  }
  if (!state.talked.has('bram') && state.crystalsHeld === 0) {
    return 'Speak with Fisher Bram at the harbour (E).';
  }
  const near = nearestCrystal();
  if (!near) return 'Return to the altar on Lighthouse Hill.';
  const place = placeById(near.crystal.place);
  return `Recover the tide crystal at ${place.name} — ${Math.round(near.distance)} paces, follow the gold route.`;
}

let toastTimer = 0;
function toast(kicker, title, text) {
  $('toast-kicker').textContent = kicker;
  $('toast-title').textContent = title;
  $('toast-text').textContent = text;
  $('toast').hidden = false;
  toastTimer = 4.2;
}

function showOverlay(kicker, title, text, button) {
  $('overlay-kicker').textContent = kicker;
  $('overlay-title').textContent = title;
  $('overlay-text').textContent = text;
  $('overlay-button').textContent = button;
  $('overlay').hidden = false;
}

function overlayAction() {
  audio.unlock();
  if (state.mode === 'title' || state.mode === 'paused') {
    state.mode = 'playing';
    $('overlay').hidden = true;
    if (state.time === 0) {
      toast('PLACE DISCOVERED', 'Saltmere Harbour',
        'Fisher Bram is waiting by the crates.');
    }
  } else if (state.mode === 'won' || state.mode === 'lost') {
    window.location.reload();
  }
}
$('overlay-button').addEventListener('click', overlayAction);

function togglePause() {
  if (state.mode === 'playing') {
    state.mode = 'paused';
    showOverlay('PAUSED', 'Saltmere Isles',
      'The storm waits for no one — except, briefly, for you. ' +
      `${state.crystalsHeld} of 5 crystals recovered, ` +
      `${formatCountdown(state.stormLeft)} to landfall.`,
      'Keep walking');
  } else if (state.mode === 'paused') {
    overlayAction();
  } else if (state.mode === 'map') {
    toggleMap();
  }
}

function toggleMap() {
  if (state.mode === 'playing') {
    state.mode = 'map';
    $('map-screen').hidden = false;
  } else if (state.mode === 'map') {
    state.mode = 'playing';
    $('map-screen').hidden = true;
  }
}

// ---------------------------------------------------------------- actions
function jump() {
  const p = state.player;
  if (!p.grounded) return;
  p.vy = 6.4;
  p.grounded = false;
  audio.jump();
}

function swingLantern() {
  if (state.mode !== 'playing') return;
  const p = state.player;
  if (p.attack > 0) return;
  p.attack = 1;
  audio.swing();
  for (const wisp of state.wisps) {
    if (!wisp.alive) continue;
    const d = distance2d(p.x, p.z, wisp.x, wisp.z);
    if (d > 3.6) continue;
    const toWisp = Math.atan2(wisp.x - p.x, wisp.z - p.z);
    if (Math.abs(angleDelta(p.yaw, toWisp)) > 1.25) continue;
    wisp.hp -= 1;
    audio.hit();
    // Knock the wisp back so a swing buys breathing room.
    wisp.x += Math.sin(toWisp) * 3.2;
    wisp.z += Math.cos(toWisp) * 3.2;
    if (wisp.hp <= 0) {
      wisp.alive = false;
      p.health = clamp(p.health + 14, 0, 100);
      toast('STORM-WISP BANISHED', '+14 health',
        'It dissolves into rain and a smell of ozone.');
    }
  }
}

function startDialogue(npc) {
  const local = state.crystals.find((c) => c.place === npc.place);
  const lines = local && local.taken && state.talked.has(npc.id)
    ? [npc.after]
    : npc.lines;
  state.dialogue = { npc, lines, index: 0 };
  state.mode = 'dialogue';
  state.talked.add(npc.id);
  $('dialogue-name').textContent = npc.name;
  $('dialogue-text').textContent = lines[0];
  $('dialogue').hidden = false;
  audio.talk();
}

function advanceDialogue() {
  const d = state.dialogue;
  if (!d) return;
  d.index += 1;
  audio.talk();
  if (d.index >= d.lines.length) {
    state.dialogue = null;
    state.mode = 'playing';
    $('dialogue').hidden = true;
  } else {
    $('dialogue-text').textContent = d.lines[d.index];
  }
}

function interact() {
  if (state.mode === 'dialogue') {
    advanceDialogue();
    return;
  }
  if (state.mode !== 'playing') return;
  const p = state.player;
  // The altar first: it is the whole point of the walk.
  if (distance2d(p.x, p.z, 34, -64) < 4.2) {
    if (state.crystalsHeld >= 5 && !state.beaconLit) {
      lightBeacon();
    } else if (!state.beaconLit) {
      toast('THE BEACON ALTAR',
        `${state.crystalsHeld} of 5 crystals`,
        'Five sockets wait. The road knows where the rest are.');
      audio.discover();
    }
    return;
  }
  for (const npc of state.islanders) {
    if (distance2d(p.x, p.z, npc.x, npc.z) < 3.8) {
      startDialogue(npc);
      return;
    }
  }
}

function lightBeacon() {
  state.beaconLit = true;
  state.mode = 'won';
  audio.beacon();
  setTimeout(() => audio.win(), 900);
  const minutes = Math.floor((STORM_SECONDS - state.stormLeft) / 60);
  const seconds = Math.floor((STORM_SECONDS - state.stormLeft) % 60);
  showOverlay('THE BEACON BURNS', 'Saltmere Isles',
    `Five crystals sing in the altar and the great lamp wakes. ` +
    `Its beams sweep the water, the storm hesitates — then turns ` +
    `aside, grumbling, toward empty sea. You crossed the isle in ` +
    `${minutes}:${String(seconds).padStart(2, '0')}, discovered ` +
    `${state.discovered.size} of 5 landmarks, and the harbour ` +
    `lamps come on below like a second, smaller constellation.`,
    'Walk the isle again');
}

function lose(reason) {
  if (state.mode === 'lost' || state.mode === 'won') return;
  state.mode = 'lost';
  audio.lose();
  showOverlay('THE STORM ARRIVES', 'Saltmere Isles',
    `${reason} The beacon stays dark, the boats knock together in ` +
    `the harbour, and Saltmere weathers the night the hard way. ` +
    `You recovered ${state.crystalsHeld} of 5 crystals and found ` +
    `${state.discovered.size} of 5 landmarks. The gold road will ` +
    `still be there at dawn.`,
    'Try the crossing again');
}

// ---------------------------------------------------------------- update
function updatePlayer(dt) {
  const p = state.player;
  // Camera-relative movement: W walks away from the camera.
  let ix = 0;
  let iz = 0;
  if (keys.has('w') || keys.has('arrowup')) iz += 1;
  if (keys.has('s') || keys.has('arrowdown')) iz -= 1;
  if (keys.has('a')) ix -= 1;
  if (keys.has('d')) ix += 1;
  if (keys.has('arrowleft')) state.camera.yaw += dt * 1.9;
  if (keys.has('arrowright')) state.camera.yaw -= dt * 1.9;
  if (keys.has('q')) state.camera.yaw += dt * 1.9;

  const wantSprint = keys.has('shift') && p.stamina > 1 && iz > 0;
  const groundHere = heightAt(p.x, p.z);
  const wading = groundHere < 0.25;
  let speed = wantSprint ? 11.5 : 6.8;
  if (wading) speed *= 0.45;

  p.moving = ix !== 0 || iz !== 0;
  if (p.moving) {
    const moveYaw = state.camera.yaw + Math.atan2(ix, iz);
    p.yaw += angleDelta(p.yaw, moveYaw) * Math.min(1, dt * 10);
    const nx = p.x + Math.sin(moveYaw) * speed * dt;
    const nz = p.z + Math.cos(moveYaw) * speed * dt;
    // Deep water and cliff faces refuse passage; beaches are fine.
    const nh = heightAt(nx, nz);
    if (nh > -1.15 && nh - groundHere < 1.65) {
      p.x = clamp(nx, -122, 122);
      p.z = clamp(nz, -122, 122);
    } else if (heightAt(nx, p.z) > -1.15) {
      p.x = clamp(nx, -122, 122);
    } else if (heightAt(p.x, nz) > -1.15) {
      p.z = clamp(nz, -122, 122);
    }
    p.walkPhase += dt * (wantSprint ? 13.5 : 9.5);
    if (wantSprint) p.stamina = clamp(p.stamina - dt * 17, 0, 100);
    if (Math.sin(p.walkPhase) > 0.96 && p.grounded) audio.step();
  }
  if (!wantSprint) p.stamina = clamp(p.stamina + dt * 13, 0, 100);

  // Gravity and ground following.
  const ground = heightAt(p.x, p.z);
  if (!p.grounded || p.y > ground + 0.02) {
    p.vy -= 19 * dt;
    p.y += p.vy * dt;
    if (p.y <= ground) {
      p.y = ground;
      p.vy = 0;
      p.grounded = true;
    }
  } else {
    p.y = ground;
  }

  if (p.attack > 0) p.attack = Math.max(0, p.attack - dt * 2.6);

  // Gentle recovery once out of trouble.
  if (state.time - state.lastHurtAt > 7 && p.health > 0) {
    p.health = clamp(p.health + dt * 1.6, 0, 100);
  }
}

function updateWorld(dt) {
  state.time += dt;
  state.hour = (state.hour + dt / DAY_SECONDS_PER_HOUR) % 24;
  state.stormLeft -= dt;
  if (state.stormLeft <= 0 && !state.beaconLit) {
    lose('Landfall. Rain arrives sideways and the harbour bell ' +
      'rings itself.');
    return;
  }

  // Rain squalls roll through on a fixed, learnable rhythm, and
  // grow more frequent as the storm approaches.
  const cycle = (state.time % 95) / 95;
  const urgency = 1 - state.stormLeft / STORM_SECONDS;
  const squall = cycle > 0.62 && cycle < 0.86 ? 1 : 0;
  const rainTarget = squall * (0.45 + urgency * 0.55);
  state.rain += (rainTarget - state.rain) * Math.min(1, dt * 0.5);
  if (state.rain > 0.55 && state.time > state.thunderAt) {
    state.thunderAt = state.time + 14 + (state.time % 7);
    audio.thunder();
  }

  const p = state.player;

  // Discovery: walking into a landmark's terrace names it.
  for (const place of PLACES) {
    if (state.discovered.has(place.id)) continue;
    if (distance2d(p.x, p.z, place.x, place.z) < 21) {
      state.discovered.add(place.id);
      toast('PLACE DISCOVERED', place.name, place.blurb);
      audio.discover();
    }
  }

  // Crystal pickup by touch.
  for (const crystal of state.crystals) {
    if (crystal.taken) continue;
    if (distance2d(p.x, p.z, crystal.x, crystal.z) < 2.6) {
      crystal.taken = true;
      state.crystalsHeld += 1;
      const place = placeById(crystal.place);
      toast('TIDE CRYSTAL RECOVERED',
        `${state.crystalsHeld} of 5 — ${place.name}`,
        state.crystalsHeld >= 5
          ? 'All five. Now the altar on Lighthouse Hill.'
          : 'It hums against your ribs like a held note.');
      audio.crystal(state.crystalsHeld);
    }
  }

  // Islanders turn to face the hero when close.
  for (const npc of state.islanders) {
    if (distance2d(p.x, p.z, npc.x, npc.z) < 9) {
      const want = Math.atan2(p.x - npc.x, p.z - npc.z);
      npc.yaw += angleDelta(npc.yaw, want) * Math.min(1, dt * 4);
    }
  }

  // Wisps patrol their nests, chase within range, and sting on
  // contact. Night and rain make them bolder and faster.
  const bold = 1 + state.rain * 0.35 +
    (state.hour > 19.5 || state.hour < 5.5 ? 0.3 : 0);
  state.hurtCooldown = Math.max(0, state.hurtCooldown - dt);
  for (const wisp of state.wisps) {
    if (!wisp.alive) continue;
    wisp.touchCooldown = Math.max(0, wisp.touchCooldown - dt);
    const d = distance2d(p.x, p.z, wisp.x, wisp.z);
    let tx;
    let tz;
    let speed;
    if (d < 17 * bold) {
      tx = p.x;
      tz = p.z;
      speed = 4.6 * bold;
    } else {
      tx = wisp.homeX + Math.cos(state.time * 0.5 + wisp.phase) * 5;
      tz = wisp.homeZ + Math.sin(state.time * 0.42 + wisp.phase) * 5;
      speed = 2.1;
    }
    const wd = distance2d(wisp.x, wisp.z, tx, tz);
    if (wd > 0.4) {
      wisp.x += ((tx - wisp.x) / wd) * Math.min(wd, speed * dt);
      wisp.z += ((tz - wisp.z) / wd) * Math.min(wd, speed * dt);
    }
    if (d < 1.7 && wisp.touchCooldown <= 0 && state.hurtCooldown <= 0) {
      wisp.touchCooldown = 1.4;
      state.hurtCooldown = 0.9;
      state.lastHurtAt = state.time;
      p.health = clamp(p.health - 11, 0, 100);
      audio.hurt();
      toast('STORM-WISP STING', `${Math.round(p.health)} health`,
        'Swing your lantern with F to drive them off.');
      if (p.health <= 0) {
        lose('The wisps worried you down into the wet grass, and ' +
          'the rain did the rest.');
      }
    }
  }

  // Interaction prompt.
  state.prompt = '';
  if (state.mode === 'playing') {
    if (distance2d(p.x, p.z, 34, -64) < 4.2) {
      state.prompt = state.crystalsHeld >= 5
        ? 'E — set the crystals in the altar'
        : 'E — examine the beacon altar';
    } else {
      for (const npc of state.islanders) {
        if (distance2d(p.x, p.z, npc.x, npc.z) < 3.8) {
          state.prompt = `E — talk with ${npc.name}`;
          break;
        }
      }
    }
  }

  if (toastTimer > 0) {
    toastTimer -= dt;
    if (toastTimer <= 0) $('toast').hidden = true;
  }

  const shore = clamp(1 - Math.abs(heightAt(p.x, p.z)) / 6, 0, 1);
  audio.setAmbience(state.rain, heightAt(p.x, p.z), shore);
}

function update(dt) {
  if (state.frozen) {
    state.time += dt; // windmill and water keep moving; nothing bites
    return;
  }
  if (state.mode === 'playing') {
    updatePlayer(dt);
    updateWorld(dt);
  } else if (state.mode === 'title' || state.mode === 'won' ||
    state.mode === 'lost') {
    // The world idles behind the card: windmill turns, boats bob,
    // and on the title screen the camera slowly orbits the harbour.
    state.time += dt;
    if (state.mode === 'title') {
      state.camera.yaw += dt * 0.07;
    }
  }
}

// ---------------------------------------------------------------- HUD
$('compass-tape').innerHTML = compassTapeHtml();

function refreshHud() {
  const p = state.player;
  $('quest-step').textContent = questStepText();
  $('crystal-count').textContent = `◆ ${state.crystalsHeld} / 5`;
  $('place-count').textContent = `⚑ ${state.discovered.size} / 5 places`;
  $('clock').textContent = formatClock(state.hour);
  $('storm-time').textContent = formatCountdown(state.stormLeft);
  $('storm-fill').style.width =
    `${clamp(state.stormLeft / STORM_SECONDS, 0, 1) * 100}%`;
  $('storm').classList.toggle('danger', state.stormLeft < 90);
  $('health-fill').style.width = `${p.health}%`;
  $('health-text').textContent = `${Math.round(p.health)}`;
  $('stamina-fill').style.width = `${p.stamina}%`;
  const prompt = $('prompt');
  prompt.hidden = !state.prompt || state.mode !== 'playing';
  prompt.textContent = state.prompt;

  // Compass tape: middle repeat centred, offset by facing.
  const repeatWidth = 360;
  const tapeX = 170 - repeatWidth - 22.5 + compassOffset(state.camera.yaw);
  $('compass-tape').style.transform = `translateX(${tapeX}px)`;

  const mapState = {
    player: p,
    crystals: state.crystals,
    discovered: state.discovered,
    target: objectiveTarget(),
  };
  drawMap($('minimap'), mapState, { routePulse: state.time });
  if (state.mode === 'map') {
    drawMap($('bigmap'), mapState,
      { labels: true, routePulse: state.time });
  }
}

// ---------------------------------------------------------------- frame
let lastStamp = performance.now();
function frame(stamp) {
  const dt = clamp((stamp - lastStamp) / 1000, 0, 0.05);
  lastStamp = stamp;
  update(dt);

  const p = state.player;
  const titleOrbit = state.mode === 'title';
  const target = titleOrbit
    ? [2, heightAt(2, 80) + 3.2, 80]
    : [p.x, p.y + 2.1, p.z];
  renderer.draw({
    time: state.time,
    hour: state.hour,
    rain: state.rain,
    camera: {
      target,
      yaw: state.camera.yaw,
      pitch: titleOrbit ? 0.3 : state.camera.pitch,
      dist: titleOrbit ? 26 : state.camera.dist,
    },
    player: {
      x: p.x, y: p.y, z: p.z, yaw: p.yaw,
      walkPhase: p.walkPhase, moving: p.moving, attack: p.attack,
    },
    islanders: state.islanders,
    wisps: state.wisps,
    crystals: state.crystals,
    crystalsHeld: state.crystalsHeld,
    beaconLit: state.beaconLit,
  });
  refreshHud();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ------------------------------------------------- staged screenshot states
function stage(setup) {
  state.mode = 'playing';
  state.frozen = true;
  state.player.health = 100;
  $('overlay').hidden = true;
  // Wisps wait at their nests, off the hero, in staged shots.
  for (const wisp of state.wisps) { wisp.x = wisp.homeX; wisp.z = wisp.homeZ; }
  setup();
  state.player.y = heightAt(state.player.x, state.player.z);
}

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
if (shot === 'cover') {
  // The opening view: hero on the harbour road, Fisher Bram ahead,
  // cottages either side, the gold route climbing toward the
  // village and the windmill beyond.
  stage(() => {
    state.hour = 10.4;
    Object.assign(state.player, { x: 0, z: 79, yaw: Math.PI, moving: true, walkPhase: 1.2 });
    Object.assign(state.camera, { yaw: Math.PI - 0.16, pitch: 0.3, dist: 11.5 });
  });
} else if (shot === 'map') {
  stage(() => {
    state.hour = 13.2;
    state.crystalsHeld = 2;
    state.discovered = new Set(PLACES.map((p) => p.id));
    state.crystals[0].taken = true;
    state.crystals[1].taken = true;
    Object.assign(state.player, { x: 2, z: 12, yaw: -1.2 });
    Object.assign(state.camera, { yaw: -1.2, pitch: 0.34, dist: 12.5 });
  });
  toggleMap();
} else if (shot === 'temple') {
  stage(() => {
    state.hour = 18.35;
    state.crystalsHeld = 3;
    state.discovered = new Set(['harbour', 'village', 'farm', 'temple']);
    state.crystals[0].taken = true;
    state.crystals[1].taken = true;
    state.crystals[2].taken = true;
    Object.assign(state.player, { x: -31, z: -36, yaw: -2.42, moving: true, walkPhase: 2.4 });
    state.wisps[0].x = -46; state.wisps[0].z = -52;
    Object.assign(state.camera, { yaw: -2.42, pitch: 0.3, dist: 12 });
    toast('PLACE DISCOVERED', 'Sunken Temple',
      'Older than the harbour. The tide still visits.');
    toastTimer = 99;
    $('toast').hidden = true; // pillars and crystal carry the shot
  });
} else if (shot === 'beacon') {
  stage(() => {
    state.hour = 20.6;
    state.rain = 0.55;
    state.crystalsHeld = 5;
    state.beaconLit = true;
    state.stormLeft = 132;
    state.discovered = new Set(PLACES.map((p) => p.id));
    for (const c of state.crystals) c.taken = true;
    Object.assign(state.player, { x: 24, z: -54, yaw: 2.5, moving: false });
    for (const w of state.wisps) { w.x = -40; w.z = -46; }
    Object.assign(state.camera, { yaw: 2.5, pitch: -0.04, dist: 17 });
    toast('THE BEACON BURNS', 'Saltmere Isles',
      'Five crystals sing, and the storm turns aside.');
    toastTimer = 99;
    $('toast').hidden = true; // let the tower and beams speak
  });
}

// ------------------------------------------------------------- autotest
// ?autotest walks the quest with the real update functions: talk,
// collect every crystal by standing on it, climb to the altar,
// light the beacon, and verify the win state. Used headlessly.
if (params.has('autotest')) {
  const log = [];
  const step = (seconds) => {
    const steps = Math.ceil(seconds * 30);
    for (let i = 0; i < steps; i += 1) update(1 / 30);
  };
  try {
    overlayAction();
    log.push(`mode=${state.mode}`);
    // Talk to Bram and read every line.
    state.player.x = 4;
    state.player.z = 82;
    interact();
    log.push(`dialogue=${state.mode}`);
    let guard = 0;
    while (state.mode === 'dialogue' && guard < 10) {
      interact();
      guard += 1;
    }
    log.push(`after-talk=${state.mode}`);
    // Movement: hold W for two seconds, the hero must travel.
    const startX = state.player.x;
    const startZ = state.player.z;
    keys.add('w');
    step(2);
    keys.delete('w');
    const travelled = distance2d(startX, startZ, state.player.x, state.player.z);
    log.push(`travelled=${travelled.toFixed(1)}`);
    // Collect each crystal by standing where it waits.
    for (const crystal of state.crystals) {
      state.player.x = crystal.x;
      state.player.z = crystal.z;
      state.player.y = heightAt(crystal.x, crystal.z);
      step(0.2);
    }
    log.push(`crystals=${state.crystalsHeld}`);
    log.push(`places=${state.discovered.size}`);
    // Swing at a wisp placed in front of the hero.
    const wisp = state.wisps[0];
    wisp.x = state.player.x + Math.sin(state.player.yaw) * 2;
    wisp.z = state.player.z + Math.cos(state.player.yaw) * 2;
    swingLantern();
    step(1);
    swingLantern();
    log.push(`wisp-alive=${wisp.alive}`);
    // Altar: light the beacon and win.
    state.player.x = 34;
    state.player.z = -62;
    interact();
    log.push(`beacon=${state.beaconLit}`);
    log.push(`mode=${state.mode}`);
    const pass = state.mode === 'won' && state.crystalsHeld === 5 &&
      travelled > 5 && !wisp.alive;
    $('test-result').hidden = false;
    $('test-result').textContent =
      `${pass ? 'AUTOTEST PASS' : 'AUTOTEST FAIL'} ${log.join(' ')}`;
    document.title = pass ? 'AUTOTEST PASS' : 'AUTOTEST FAIL';
  } catch (err) {
    $('test-result').hidden = false;
    $('test-result').textContent = `AUTOTEST ERROR ${err.message} ${log.join(' ')}`;
    document.title = 'AUTOTEST ERROR';
  }
}

// Exposed for headless playtests; harmless in normal play.
window.__saltmere = { state, interact, swingLantern, toggleMap };
