// world.js — the island of Saltmere: terrain, landmarks, the gold
// route that links them, and every prop scattered over it.
//
// Coordinates: x east, z south, y up. The island is a rough disc of
// radius WORLD_RADIUS centred on the origin; the sea sits at y = 0
// and the lighthouse hill rises to about y = 17. Everything here is
// pure data plus heightAt(), so the renderer, the minimap and the
// movement code all agree on the same island.

import { clamp, distance2d, fbm, forkRng, range, smooth } from './rng.js';

export const WORLD_RADIUS = 118;
export const SEA_LEVEL = 0;

// The five landmarks. `flat` is the radius levelled for buildings,
// `crystal` is where that landmark's tide crystal waits, and
// `blurb` is the discovery toast. Order is the suggested route.
export const PLACES = [
  {
    id: 'harbour',
    name: 'Saltmere Harbour',
    x: 2, z: 80, flat: 17, height: 1.6,
    blurb: 'Fishing boats, gulls, and the road inland.',
    crystal: { x: -9, z: 70 },
    icon: '⚓',
  },
  {
    id: 'village',
    name: 'Market Village',
    x: -54, z: 34, flat: 18, height: 3.4,
    blurb: 'Striped stalls and the best bread on the isle.',
    crystal: { x: -63, z: 25 },
    icon: '⌂',
  },
  {
    id: 'farm',
    name: 'Windmill Farm',
    x: 50, z: 22, flat: 17, height: 4.6,
    blurb: 'Wheat, a turning sail, and a very proud miller.',
    crystal: { x: 59, z: 13 },
    icon: '✿',
  },
  {
    id: 'temple',
    name: 'Sunken Temple',
    x: -40, z: -46, flat: 16, height: 2.2,
    blurb: 'Older than the harbour. The tide still visits.',
    crystal: { x: -40, z: -46 },
    icon: '♜',
  },
  {
    id: 'lighthouse',
    name: 'Lighthouse Hill',
    x: 36, z: -68, flat: 15, height: 15.5,
    blurb: 'The dark beacon. Everything ends — or begins — here.',
    crystal: { x: 27, z: -59 },
    icon: '♖',
  },
];

export function placeById(id) {
  return PLACES.find((p) => p.id === id);
}

// The gold route: a dirt road a player can actually follow on foot,
// harbour to village to farm, then the long climb north past the
// temple to the lighthouse. Terrain near it is coloured as packed
// earth and the minimap draws it as a dotted gold line.
export const ROUTE = [
  [2, 84], [-6, 68], [-20, 56], [-38, 46], [-54, 36],
  [-44, 22], [-24, 14], [2, 12], [28, 16], [50, 22],
  [34, 6], [12, -8], [-12, -22], [-32, -36], [-40, -46],
  [-22, -56], [2, -62], [22, -66], [36, -68],
];

// Branch spurs from the road to each crystal, so the last few steps
// are always signposted by worn ground.
export const SPURS = PLACES.map((p) => [p.x, p.z, p.crystal.x, p.crystal.z]);

function distanceToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / len2, 0, 1);
  return distance2d(px, pz, ax + dx * t, az + dz * t);
}

export function distanceToRoute(x, z) {
  let best = Infinity;
  for (let i = 0; i < ROUTE.length - 1; i += 1) {
    const d = distanceToSegment(x, z, ROUTE[i][0], ROUTE[i][1],
      ROUTE[i + 1][0], ROUTE[i + 1][1]);
    if (d < best) best = d;
  }
  for (const [ax, az, bx, bz] of SPURS) {
    const d = distanceToSegment(x, z, ax, az, bx, bz);
    if (d < best) best = d;
  }
  return best;
}

// Terrain height. A radial island mask, two octaves of hills, a
// deliberate shoulder under the lighthouse, then each landmark
// levels its own terrace so houses sit flat.
export function heightAt(x, z) {
  const r = Math.sqrt(x * x + z * z);
  const mask = smooth(1 - r / WORLD_RADIUS);
  let h = -3.2 + mask * 6.4;
  h += (fbm(x * 0.016 + 4.2, z * 0.016 + 1.7) - 0.5) * 11 * mask;
  h += (fbm(x * 0.055 + 9.1, z * 0.055 + 6.3) - 0.5) * 2.2 * mask;
  // Lighthouse shoulder: a broad cone the road switchbacks up.
  const dl = distance2d(x, z, 36, -68);
  h += Math.max(0, 1 - dl / 46) ** 2 * 13;
  // Temple hollow: the ruin sits in a shallow tidal bowl.
  const dt = distance2d(x, z, -40, -46);
  h -= Math.max(0, 1 - dt / 30) ** 2 * 2.4;
  // Level each landmark terrace.
  for (const p of PLACES) {
    const d = distance2d(x, z, p.x, p.z);
    if (d < p.flat * 1.7) {
      const t = smooth(1 - Math.max(0, d - p.flat * 0.55) / (p.flat * 1.15));
      h = h * (1 - t) + p.height * t;
    }
  }
  return h;
}

// Surface colour before lighting. Returns [r, g, b] in 0..255.
export function groundColour(x, z, h) {
  const road = distanceToRoute(x, z);
  const jitter = fbm(x * 0.11 + 2.2, z * 0.11 + 8.8);
  let rgb;
  if (h < 0.35) rgb = [226, 205, 158]; // wet sand
  else if (h < 1.1) rgb = [214, 196, 146]; // dry sand
  else if (h > 13.8) rgb = [150, 148, 152]; // high rock
  else if (h > 9.5) rgb = [122, 146, 96]; // thin upland grass
  else rgb = [96 + jitter * 34, 158 + jitter * 30, 74 + jitter * 20];
  if (h >= 0.35 && road < 2.6) {
    const t = smooth(1 - road / 2.6) * 0.9;
    const dirt = [178, 146, 102];
    rgb = rgb.map((c, i) => c * (1 - t) + dirt[i] * t);
  }
  // Temple plaza: worn flagstones.
  const dt = distance2d(x, z, -40, -46);
  if (dt < 11) {
    const t = smooth(1 - dt / 11) * 0.85;
    const stone = [168, 164, 156];
    rgb = rgb.map((c, i) => c * (1 - t) + stone[i] * t);
  }
  return rgb;
}

function clearOfPlaces(x, z, margin) {
  return PLACES.every((p) => distance2d(x, z, p.x, p.z) > p.flat * 0.62 + margin);
}

// Trees: pines on the heights, round oaks in the lowlands. Kept off
// the road and out of the landmark terraces so routes stay readable.
export function scatterTrees() {
  const rng = forkRng('trees');
  const trees = [];
  let guard = 0;
  while (trees.length < 240 && guard < 6000) {
    guard += 1;
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * (WORLD_RADIUS - 12);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const h = heightAt(x, z);
    if (h < 1.3 || h > 13) continue;
    if (distanceToRoute(x, z) < 4.2) continue;
    if (!clearOfPlaces(x, z, 1)) continue;
    trees.push({
      x, z, h,
      pine: h > 5.5 || rng() < 0.35,
      scale: range(rng, 0.75, 1.22),
      hue: rng(),
    });
  }
  return trees;
}

export function scatterRocks() {
  const rng = forkRng('rocks');
  const rocks = [];
  let guard = 0;
  while (rocks.length < 90 && guard < 3000) {
    guard += 1;
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * (WORLD_RADIUS - 4);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const h = heightAt(x, z);
    if (h < -0.6) continue;
    if (distanceToRoute(x, z) < 3.4) continue;
    rocks.push({ x, z, h, scale: range(rng, 0.5, 1.9), turn: rng() * Math.PI * 2 });
  }
  return rocks;
}

// Buildings per landmark, hand-placed so each place reads at a
// glance: harbour cottages and boats, market stalls, farmhouse and
// windmill, temple pillars, the striped lighthouse itself.
// Each entry: {kind, x, z, turn, wall, roof, scale}
export function buildings() {
  const list = [];
  const add = (kind, x, z, turn, wall, roof, scale = 1) =>
    list.push({ kind, x, z, turn, wall, roof, scale });

  // Harbour: cottages along the quay, boats at anchor, crates.
  add('house', -8, 86, 0.3, [244, 231, 205], [178, 74, 56]);
  add('house', 10, 88, -0.2, [205, 226, 238], [70, 110, 150]);
  add('house', 16, 76, -1.2, [248, 220, 180], [150, 90, 60], 0.9);
  add('boat', -14, 96, 0.7, [160, 60, 48], [245, 240, 225]);
  add('boat', 8, 100, -0.4, [52, 96, 140], [245, 240, 225], 1.15);
  add('boat', 22, 92, 1.9, [70, 130, 90], [245, 240, 225], 0.85);
  add('crates', 4, 90, 0.4, [170, 130, 84], [140, 104, 64]);
  add('crates', -4, 74, 1.1, [170, 130, 84], [140, 104, 64], 0.8);
  add('lamp', 0, 82, 0, [60, 60, 66], [255, 214, 120]);
  add('lamp', -12, 72, 0, [60, 60, 66], [255, 214, 120]);

  // Market village: houses around a square, striped stalls.
  add('house', -66, 42, 0.8, [246, 236, 214], [190, 92, 60]);
  add('house', -44, 44, -0.6, [224, 238, 220], [84, 128, 92]);
  add('house', -64, 22, 2.4, [240, 222, 196], [150, 84, 110]);
  add('house', -42, 26, -2.2, [214, 228, 244], [70, 100, 160], 1.1);
  add('stall', -56, 32, 0.2, [200, 70, 60], [248, 240, 224]);
  add('stall', -50, 38, -0.9, [60, 120, 170], [248, 240, 224]);
  add('stall', -58, 40, 1.4, [70, 150, 96], [248, 240, 224], 0.9);
  add('lamp', -54, 34, 0, [60, 60, 66], [255, 214, 120]);
  add('crates', -47, 32, 0.9, [170, 130, 84], [140, 104, 64], 0.85);

  // Windmill farm: the mill, farmhouse, barn, hay bales, fences.
  add('windmill', 56, 14, -0.6, [242, 234, 214], [160, 96, 62], 1.25);
  add('house', 42, 30, 0.5, [248, 238, 216], [178, 74, 56], 1.05);
  add('barn', 58, 32, -0.3, [168, 66, 54], [110, 84, 70], 1.15);
  add('hay', 46, 14, 0.4, [232, 196, 110], [206, 168, 84]);
  add('hay', 38, 20, 1.2, [232, 196, 110], [206, 168, 84], 0.85);
  add('hay', 52, 38, 2.1, [232, 196, 110], [206, 168, 84], 0.95);
  add('fence', 44, 40, 0.1, [150, 116, 78], [130, 98, 64]);
  add('fence', 54, 42, -0.2, [150, 116, 78], [130, 98, 64]);

  // Sunken temple: a ring of pillars, two fallen, a broken arch.
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const broken = i === 2 || i === 5;
    add(broken ? 'pillar-broken' : 'pillar',
      -40 + Math.cos(a) * 9, -46 + Math.sin(a) * 9, a,
      [196, 190, 176], [170, 164, 150], broken ? 0.55 : 1);
  }
  add('arch', -40, -56, 0, [196, 190, 176], [170, 164, 150]);
  add('crates', -31, -40, 0.7, [170, 130, 84], [140, 104, 64], 0.7);

  // Lighthouse hill: the tower, keeper's cottage, beacon altar.
  add('lighthouse', 40, -72, 0, [246, 242, 234], [198, 64, 52], 1.3);
  add('house', 28, -74, 0.9, [244, 231, 205], [70, 110, 150], 0.95);
  add('altar', 34, -64, 0.4, [150, 156, 168], [125, 240, 226]);
  add('lamp', 32, -62, 0, [60, 60, 66], [255, 214, 120]);
  add('fence', 24, -66, 0.8, [150, 116, 78], [130, 98, 64]);

  for (const b of list) b.h = heightAt(b.x, b.z);
  return list;
}

// Islanders. Each has a home spot, a colour scheme, and lines that
// change once their local crystal is recovered — talking is how the
// route gets explained inside the fiction.
export const ISLANDERS = [
  {
    id: 'bram', name: 'Fisher Bram', place: 'harbour',
    x: 4, z: 84, turn: 2.8,
    coat: [52, 96, 140], hat: [232, 196, 84], skin: [232, 186, 150],
    lines: [
      'Wren! Thank the tide you came. The beacon went dark at dawn, and a storm is walking in off the deep water.',
      'Five tide crystals keep that lamp lit, and the squall scattered every one. Follow the gold road — it touches every landmark on the isle.',
      'Mine washed up by the west crates. Mind the storm-wisps after dark; swing your lantern with F if they crowd you.',
    ],
    after: 'One crystal home. The road north is kind until the temple — then it climbs. Keep your lantern swinging, Wren.',
  },
  {
    id: 'mira', name: 'Mira the Merchant', place: 'village',
    x: -53, z: 35, turn: -0.4,
    coat: [168, 64, 96], hat: [248, 240, 224], skin: [196, 140, 104],
    lines: [
      'Crystals? One fell behind my stall row, north-west corner. Take it — a dark beacon is terrible for trade.',
      'Press M whenever the isle feels big. The map marks every crystal the tide left behind.',
      'And eat something before the temple. You look like a gull in a gale.',
    ],
    after: 'That is the village crystal sorted. Old Tomas at the windmill will pretend his is lost. It is not. It is by his hay.',
  },
  {
    id: 'tomas', name: 'Miller Tomas', place: 'farm',
    x: 48, z: 24, turn: 0.9,
    coat: [110, 128, 72], hat: [160, 116, 72], skin: [238, 198, 162],
    lines: [
      'Aye, a crystal. Landed in my wheat like a fallen star. North-east of the mill, past the hay bales.',
      'Sprint with Shift on the flat, but save your breath for Lighthouse Hill. That climb eats stamina whole.',
      'The temple one sits in the middle of the old ring. Wisps nest there. Go careful, or go at noon.',
    ],
    after: 'Good. Now the temple, then the hill. Keeper Ana keeps the altar — five crystals and she will know the words.',
  },
  {
    id: 'ana', name: 'Keeper Ana', place: 'lighthouse',
    x: 33, z: -66, turn: 2.2,
    coat: [84, 64, 128], hat: [198, 64, 52], skin: [214, 160, 122],
    lines: [
      'You climbed all this way in a rising wind. The isle chose well, tide-runner.',
      'Bring me five crystals and set them in the altar. The beacon does the rest — it has opinions about storms.',
      'One crystal is close: down the south-west spur, where the path bends. The others wait along the gold road.',
    ],
    after: 'The altar is humming. Set the crystals in, Wren, and let us argue with the weather.',
  },
];

// Storm-wisp nests: they drift around these points and chase the
// player who comes close, worse at night and in rain.
export const WISP_NESTS = [
  { x: -40, z: -46, count: 3 },
  { x: 10, z: -20, count: 2 },
  { x: -24, z: 8, count: 2 },
  { x: 30, z: -58, count: 2 },
  { x: -62, z: 16, count: 1 },
];

export const SPAWN = { x: 2, z: 86, yaw: Math.PI }; // facing inland
