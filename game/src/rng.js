// rng.js — deterministic randomness for Saltmere Isles.
//
// The whole island is grown from one seed: terrain noise, tree and
// rock placement, wisp patrols and rain timing all draw from streams
// forked off SALT_SEED. Two runs of the game therefore build exactly
// the same world, which is what makes the screenshots honest and the
// autotest reproducible. Nothing in the game calls Math.random.

export const SALT_SEED = 20261224;

// mulberry32: tiny, fast, good enough for scattering trees.
export function makeRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A named stream, so adding a tree never reshuffles the wisps.
export function forkRng(name) {
  let hash = SALT_SEED;
  for (let i = 0; i < name.length; i += 1) {
    hash = Math.imul(hash ^ name.charCodeAt(i), 0x01000193) >>> 0;
  }
  return makeRng(hash);
}

export function range(rng, low, high) {
  return low + rng() * (high - low);
}

export function pick(rng, list) {
  return list[Math.floor(rng() * list.length) % list.length];
}

export function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Smoothstep easing, used for terrain falloff and camera blends.
export function smooth(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

// Shortest signed angle from a to b, in radians.
export function angleDelta(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function distance2d(ax, az, bx, bz) {
  const dx = ax - bx;
  const dz = az - bz;
  return Math.sqrt(dx * dx + dz * dz);
}

// Value noise over a seeded lattice. The terrain samples two octaves
// of this; the lattice hash keeps it stateless and reproducible.
function lattice(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function valueNoise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fz = smooth(z - iz);
  const a = lattice(ix, iz);
  const b = lattice(ix + 1, iz);
  const c = lattice(ix, iz + 1);
  const d = lattice(ix + 1, iz + 1);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fz);
}

export function fbm(x, z) {
  return (
    valueNoise(x, z) * 0.62 +
    valueNoise(x * 2.13 + 7.3, z * 2.13 + 3.1) * 0.26 +
    valueNoise(x * 4.31 + 13.7, z * 4.31 + 9.4) * 0.12
  );
}
