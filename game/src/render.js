// render.js — a small software 3D renderer for Saltmere Isles.
//
// No engine, no library: the island is a few thousand flat-shaded
// polygons projected by hand and painted back-to-front. Terrain is a
// precomputed mesh; buildings, trees, islanders and the hero are
// assembled from boxes, prisms, cones and cylinders each frame, lit
// by one sun (or moon), tinted by the hour and fogged toward the
// horizon. That is plenty for a storybook island, and it keeps the
// whole game in files a judge can read.

import { clamp, forkRng, lerp } from './rng.js';
import {
  SEA_LEVEL, buildings, groundColour, heightAt, scatterRocks, scatterTrees,
} from './world.js';

const TERRAIN_STEP = 4.4;
const TERRAIN_HALF = 27; // grid cells from centre: covers radius ~119

function mix(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function css(rgb, alpha = 1) {
  const r = clamp(Math.round(rgb[0]), 0, 255);
  const g = clamp(Math.round(rgb[1]), 0, 255);
  const b = clamp(Math.round(rgb[2]), 0, 255);
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}

// Sky palettes keyed by hour: [top, horizon, sunTint, ambient, sunPower]
const SKY_KEYS = [
  { h: 0.0, top: [10, 16, 44], hor: [34, 48, 84], amb: 0.34, sun: 0.25 },
  { h: 5.0, top: [16, 24, 58], hor: [52, 62, 98], amb: 0.38, sun: 0.3 },
  { h: 6.5, top: [86, 116, 178], hor: [250, 178, 120], amb: 0.62, sun: 0.85 },
  { h: 9.0, top: [74, 150, 222], hor: [196, 228, 244], amb: 0.86, sun: 1.0 },
  { h: 15.0, top: [70, 142, 216], hor: [188, 224, 240], amb: 0.86, sun: 1.0 },
  { h: 18.0, top: [84, 104, 180], hor: [252, 164, 104], amb: 0.66, sun: 0.9 },
  { h: 19.5, top: [38, 44, 96], hor: [196, 110, 110], amb: 0.44, sun: 0.45 },
  { h: 21.0, top: [12, 18, 48], hor: [40, 54, 92], amb: 0.35, sun: 0.28 },
  { h: 24.0, top: [10, 16, 44], hor: [34, 48, 84], amb: 0.34, sun: 0.25 },
];

export function skyAt(hour) {
  let a = SKY_KEYS[0];
  let b = SKY_KEYS[SKY_KEYS.length - 1];
  for (let i = 0; i < SKY_KEYS.length - 1; i += 1) {
    if (hour >= SKY_KEYS[i].h && hour <= SKY_KEYS[i + 1].h) {
      a = SKY_KEYS[i];
      b = SKY_KEYS[i + 1];
      break;
    }
  }
  const t = (hour - a.h) / Math.max(0.001, b.h - a.h);
  // Sun path: rises east (x+) at 6h, sets west at 19h.
  const dayT = clamp((hour - 6) / 13, 0, 1);
  const sunAngle = Math.PI * dayT;
  const isDay = hour > 5.6 && hour < 19.6;
  const moonT = clamp(((hour + 24 - 19.5) % 24) / 10.5, 0, 1);
  const moonAngle = Math.PI * moonT;
  const dir = isDay
    ? [Math.cos(sunAngle), Math.sin(sunAngle) * 0.95 + 0.12, 0.42]
    : [Math.cos(moonAngle), Math.sin(moonAngle) * 0.8 + 0.15, -0.35];
  const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  return {
    top: mix(a.top, b.top, t),
    horizon: mix(a.hor, b.hor, t),
    ambient: lerp(a.amb, b.amb, t),
    sunPower: lerp(a.sun, b.sun, t),
    sunDir: dir.map((v) => v / len),
    isDay,
    darkness: clamp(1 - (lerp(a.amb, b.amb, t) - 0.32) / 0.55, 0, 1),
  };
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const trees = scatterTrees();
  const rocks = scatterRocks();
  const props = buildings();
  const stars = (() => {
    const rng = forkRng('stars');
    return Array.from({ length: 170 }, () => ({
      az: rng() * Math.PI * 2,
      el: 0.12 + rng() * 1.25,
      size: 0.7 + rng() * 1.6,
      tw: rng() * Math.PI * 2,
    }));
  })();
  const clouds = (() => {
    const rng = forkRng('clouds');
    return Array.from({ length: 16 }, () => ({
      x: (rng() - 0.5) * 460,
      z: (rng() - 0.5) * 460,
      y: 52 + rng() * 26,
      w: 34 + rng() * 46,
      drift: 0.6 + rng() * 0.9,
    }));
  })();

  // Precomputed terrain mesh: vertices, face colours, face normals.
  const terrain = (() => {
    const n = TERRAIN_HALF * 2 + 1;
    const verts = [];
    for (let iz = 0; iz < n; iz += 1) {
      for (let ix = 0; ix < n; ix += 1) {
        const x = (ix - TERRAIN_HALF) * TERRAIN_STEP;
        const z = (iz - TERRAIN_HALF) * TERRAIN_STEP;
        verts.push([x, heightAt(x, z), z]);
      }
    }
    const faces = [];
    for (let iz = 0; iz < n - 1; iz += 1) {
      for (let ix = 0; ix < n - 1; ix += 1) {
        const a = verts[iz * n + ix];
        const b = verts[iz * n + ix + 1];
        const c = verts[(iz + 1) * n + ix + 1];
        const d = verts[(iz + 1) * n + ix];
        const cx = (a[0] + c[0]) / 2;
        const cz = (a[2] + c[2]) / 2;
        const cy = (a[1] + b[1] + c[1] + d[1]) / 4;
        if (Math.hypot(cx, cz) > 124 && cy < -1) continue;
        const ux = b[0] - a[0];
        const uy = b[1] - a[1];
        const uz = b[2] - a[2];
        const vx = d[0] - a[0];
        const vy = d[1] - a[1];
        const vz = d[2] - a[2];
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
        faces.push({
          pts: [a, b, c, d],
          centre: [cx, cy, cz],
          normal: [nx, ny, nz],
          colour: groundColour(cx, cz, cy),
        });
      }
    }
    return faces;
  })();

  let polys = [];
  let cam = null;
  let sky = null;
  let fogColour = [190, 220, 240];
  let viewW = 1280;
  let viewH = 720;

  function project(p) {
    const dx = p[0] - cam.pos[0];
    const dy = p[1] - cam.pos[1];
    const dz = p[2] - cam.pos[2];
    const x = dx * cam.right[0] + dy * cam.right[1] + dz * cam.right[2];
    const y = dx * cam.up[0] + dy * cam.up[1] + dz * cam.up[2];
    const z = dx * cam.fwd[0] + dy * cam.fwd[1] + dz * cam.fwd[2];
    if (z < 0.6) return null;
    const f = (viewH * 0.5) / Math.tan(cam.fov / 2);
    return [viewW / 2 + (x / z) * f, viewH / 2 - (y / z) * f, z];
  }

  // Queue one polygon. `normal` may be null for unlit/glow surfaces.
  function poly(pts, colour, opts = {}) {
    let depth = 0;
    for (const p of pts) {
      depth += (p[0] - cam.pos[0]) * cam.fwd[0] +
        (p[1] - cam.pos[1]) * cam.fwd[1] +
        (p[2] - cam.pos[2]) * cam.fwd[2];
    }
    depth /= pts.length;
    if (depth < 0.4 || depth > 420) return;
    polys.push({
      pts, colour, depth,
      normal: opts.normal ?? null,
      alpha: opts.alpha ?? 1,
      glow: opts.glow ?? false,
      flat: opts.flat ?? false,
    });
  }

  function faceNormal(pts) {
    const [a, b, c] = pts;
    const ux = b[0] - a[0]; const uy = b[1] - a[1]; const uz = b[2] - a[2];
    const vx = c[0] - a[0]; const vy = c[1] - a[1]; const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    return [nx / l, ny / l, nz / l];
  }

  function quad(a, b, c, d, colour, opts = {}) {
    poly([a, b, c, d], colour,
      { ...opts, normal: opts.normal ?? faceNormal([a, b, c]) });
  }

  function tri(a, b, c, colour, opts = {}) {
    poly([a, b, c], colour,
      { ...opts, normal: opts.normal ?? faceNormal([a, b, c]) });
  }

  // Rotate a local point by yaw and translate. Local: x right,
  // y up, z toward viewer of the object's front.
  function place(origin, yaw, lx, ly, lz) {
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    return [
      origin[0] + lx * c + lz * s,
      origin[1] + ly,
      origin[2] - lx * s + lz * c,
    ];
  }

  // Axis-aligned box in object space: centre, half extents, yaw.
  function box(origin, yaw, cx, cy, cz, hx, hy, hz, colour, opts = {}) {
    const P = (x, y, z) => place(origin, yaw, cx + x, cy + y, cz + z);
    const faces = [
      [P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz)], // front
      [P(hx, -hy, -hz), P(-hx, -hy, -hz), P(-hx, hy, -hz), P(hx, hy, -hz)],
      [P(hx, -hy, hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(hx, hy, hz)],
      [P(-hx, -hy, -hz), P(-hx, -hy, hz), P(-hx, hy, hz), P(-hx, hy, -hz)],
      [P(-hx, hy, hz), P(hx, hy, hz), P(hx, hy, -hz), P(-hx, hy, -hz)], // top
    ];
    for (const f of faces) quad(f[0], f[1], f[2], f[3], colour, opts);
  }

  // Pitched roof prism sitting on y0, ridge along local z.
  function roof(origin, yaw, w, h, d, y0, colour) {
    const P = (x, y, z) => place(origin, yaw, x, y, z);
    const a = P(-w, y0, -d); const b = P(w, y0, -d);
    const c = P(w, y0, d); const e = P(-w, y0, d);
    const r1 = P(0, y0 + h, -d); const r2 = P(0, y0 + h, d);
    quad(a, e, r2, r1, colour);
    quad(c, b, r1, r2, colour);
    tri(e, c, r2, mix(colour, [255, 255, 255], 0.12));
    tri(b, a, r1, mix(colour, [0, 0, 0], 0.15));
  }

  function cone(origin, radius, height, colour, segments = 7, y0 = 0) {
    const apex = [origin[0], origin[1] + y0 + height, origin[2]];
    for (let i = 0; i < segments; i += 1) {
      const a1 = (i / segments) * Math.PI * 2;
      const a2 = ((i + 1) / segments) * Math.PI * 2;
      const p1 = [origin[0] + Math.cos(a1) * radius, origin[1] + y0,
        origin[2] + Math.sin(a1) * radius];
      const p2 = [origin[0] + Math.cos(a2) * radius, origin[1] + y0,
        origin[2] + Math.sin(a2) * radius];
      const shade = 0.86 + 0.14 * Math.cos(a1 - 0.7);
      tri(p1, p2, apex, colour.map((v) => v * shade));
    }
  }

  function cylinder(origin, radius, height, colour, segments = 9, y0 = 0, rTop = null) {
    const rt = rTop ?? radius;
    for (let i = 0; i < segments; i += 1) {
      const a1 = (i / segments) * Math.PI * 2;
      const a2 = ((i + 1) / segments) * Math.PI * 2;
      const b1 = [origin[0] + Math.cos(a1) * radius, origin[1] + y0,
        origin[2] + Math.sin(a1) * radius];
      const b2 = [origin[0] + Math.cos(a2) * radius, origin[1] + y0,
        origin[2] + Math.sin(a2) * radius];
      const t1 = [origin[0] + Math.cos(a1) * rt, origin[1] + y0 + height,
        origin[2] + Math.sin(a1) * rt];
      const t2 = [origin[0] + Math.cos(a2) * rt, origin[1] + y0 + height,
        origin[2] + Math.sin(a2) * rt];
      quad(b1, b2, t2, t1, colour);
    }
    // Cap.
    const cap = [];
    for (let i = 0; i < segments; i += 1) {
      const a = (i / segments) * Math.PI * 2;
      cap.push([origin[0] + Math.cos(a) * rt, origin[1] + y0 + height,
        origin[2] + Math.sin(a) * rt]);
    }
    poly(cap, mix(colour, [255, 255, 255], 0.1),
      { normal: [0, 1, 0] });
  }

  function octahedron(centre, r, colour, spin = 0, squash = 1.5) {
    const top = [centre[0], centre[1] + r * squash, centre[2]];
    const bot = [centre[0], centre[1] - r * squash, centre[2]];
    const ring = [];
    for (let i = 0; i < 4; i += 1) {
      const a = spin + (i / 4) * Math.PI * 2;
      ring.push([centre[0] + Math.cos(a) * r, centre[1],
        centre[2] + Math.sin(a) * r]);
    }
    for (let i = 0; i < 4; i += 1) {
      const shade = 0.8 + i * 0.12;
      tri(ring[i], ring[(i + 1) % 4], top,
        colour.map((v) => Math.min(255, v * shade)), { glow: true });
      tri(ring[(i + 1) % 4], ring[i], bot,
        colour.map((v) => v * shade * 0.75), { glow: true });
    }
  }

  function blobShadow(x, z, radius, alpha = 0.28) {
    const y = heightAt(x, z) + 0.07;
    const pts = [];
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      pts.push([x + Math.cos(a) * radius, y, z + Math.sin(a) * radius]);
    }
    poly(pts, [18, 34, 26], { alpha: alpha * (1 - sky.darkness * 0.7), flat: true });
  }

  // A little person: swinging limbs, coat, head, hat, optional
  // lantern in the right hand. walkPhase drives the stride.
  function person(p, opts) {
    const origin = [p.x, p.y, p.z];
    const yaw = p.yaw;
    const swing = Math.sin(opts.walkPhase ?? 0) * (opts.moving ? 0.55 : 0.04);
    const bob = opts.moving ? Math.abs(Math.cos(opts.walkPhase ?? 0)) * 0.09 : 0;
    const coat = opts.coat;
    const trousers = mix(coat, [40, 40, 52], 0.55);
    blobShadow(p.x, p.z, 0.62);
    // Legs: two boxes pivoted at the hip, approximated by offset.
    for (const side of [-1, 1]) {
      const s = side * swing;
      box(origin, yaw, side * 0.17, 0.42 + bob, s * 0.34,
        0.13, 0.42, 0.15, trousers);
      box(origin, yaw, side * 0.17, 0.06 + bob, s * 0.62 + 0.08,
        0.14, 0.07, 0.24, [62, 44, 32]); // boot
    }
    // Coat torso with a belt line and a satchel.
    box(origin, yaw, 0, 1.08 + bob, 0, 0.34, 0.42, 0.22, coat);
    box(origin, yaw, 0, 0.78 + bob, 0, 0.36, 0.09, 0.24,
      mix(coat, [0, 0, 0], 0.35));
    box(origin, yaw, -0.42, 0.95 + bob, -0.05, 0.12, 0.2, 0.2,
      [150, 108, 66]);
    // Arms; the hero's right arm swings the lantern when attacking.
    const armSwing = opts.attack > 0
      ? -2.2 + opts.attack * 2.6
      : -swing;
    box(origin, yaw, -0.46, 1.12 + bob, swing * 0.3, 0.11, 0.36, 0.12, coat);
    box(origin, yaw, 0.46, 1.12 + bob, armSwing * 0.3, 0.11, 0.36, 0.12, coat);
    box(origin, yaw, -0.46, 0.72 + bob, swing * 0.55, 0.1, 0.1, 0.1, opts.skin);
    const handZ = armSwing * 0.55;
    box(origin, yaw, 0.46, 0.72 + bob, handZ, 0.1, 0.1, 0.1, opts.skin);
    if (opts.lantern) {
      const lp = place(origin, yaw, 0.46, 0.52 + bob, handZ + 0.12);
      box([lp[0], lp[1] - 0.16, lp[2]], yaw, 0, 0.16, 0,
        0.13, 0.16, 0.13, [255, 196, 92], { glow: true });
      box([lp[0], lp[1] + 0.02, lp[2]], yaw, 0, 0.16, 0,
        0.15, 0.04, 0.15, [70, 58, 44]);
    }
    // Head, hair/hat brim and crown, a scarf knot at the throat.
    box(origin, yaw, 0, 1.72 + bob, 0, 0.21, 0.24, 0.21, opts.skin);
    box(origin, yaw, 0, 1.52 + bob, 0.16, 0.24, 0.1, 0.1, opts.scarf ?? [198, 64, 52]);
    cylinder([origin[0], origin[1] + 1.9 + bob, origin[2]], 0.34, 0.07,
      opts.hat, 9);
    cylinder([origin[0], origin[1] + 1.95 + bob, origin[2]], 0.22, 0.24,
      opts.hat, 9, 0, 0.18);
  }

  function tree(t) {
    const origin = [t.x, t.h, t.z];
    const s = t.scale;
    cylinder(origin, 0.22 * s, 1.5 * s, [104, 76, 52], 6);
    if (t.pine) {
      const green = mix([34, 96, 62], [52, 128, 76], t.hue);
      cone(origin, 1.55 * s, 2.6 * s, green, 7, 1.1 * s);
      cone(origin, 1.15 * s, 2.2 * s, mix(green, [255, 255, 255], 0.06), 7, 2.3 * s);
      cone(origin, 0.72 * s, 1.8 * s, mix(green, [255, 255, 255], 0.12), 7, 3.4 * s);
    } else {
      const green = mix([74, 148, 70], [128, 178, 78], t.hue);
      octahedron([t.x, t.h + 2.7 * s, t.z], 1.5 * s, green, t.hue * 3, 0.95);
      octahedron([t.x + 0.8 * s, t.h + 2.1 * s, t.z + 0.3 * s],
        0.95 * s, mix(green, [255, 255, 255], 0.08), t.hue * 5, 0.9);
    }
  }

  function house(b, night) {
    const o = [b.x, b.h, b.z];
    const s = b.scale;
    blobShadow(b.x, b.z, 3.4 * s, 0.2);
    box(o, b.turn, 0, 1.5 * s, 0, 2.3 * s, 1.5 * s, 1.9 * s, b.wall);
    roof(o, b.turn, 2.7 * s, 1.7 * s, 2.25 * s, 3.0 * s, b.roof);
    // Door and two windows on the front face; windows glow at night.
    box(o, b.turn, 0, 1.0 * s, 1.93 * s, 0.42 * s, 1.0 * s, 0.06, [96, 64, 42]);
    const win = night > 0.45 ? [255, 205, 110] : [140, 190, 220];
    box(o, b.turn, -1.35 * s, 1.8 * s, 1.93 * s, 0.42 * s, 0.42 * s, 0.06,
      win, { glow: night > 0.45 });
    box(o, b.turn, 1.35 * s, 1.8 * s, 1.93 * s, 0.42 * s, 0.42 * s, 0.06,
      win, { glow: night > 0.45 });
    box(o, b.turn, 1.5 * s, 3.9 * s, -0.6 * s, 0.32 * s, 0.8 * s, 0.32 * s,
      [150, 130, 118]);
  }

  function building(b, state) {
    const o = [b.x, b.h, b.z];
    const s = b.scale;
    const night = sky.darkness;
    switch (b.kind) {
      case 'house':
        house(b, night);
        break;
      case 'barn':
        blobShadow(b.x, b.z, 4 * s, 0.2);
        box(o, b.turn, 0, 1.8 * s, 0, 3.1 * s, 1.8 * s, 2.4 * s, b.wall);
        roof(o, b.turn, 3.5 * s, 2.0 * s, 2.8 * s, 3.6 * s, b.roof);
        box(o, b.turn, 0, 1.4 * s, 2.43 * s, 1.1 * s, 1.4 * s, 0.07,
          [120, 52, 42]);
        break;
      case 'stall': {
        box(o, b.turn, 0, 0.75 * s, 0, 1.7 * s, 0.75 * s, 1.0 * s,
          [150, 112, 74]);
        for (const side of [-1, 1]) {
          box(o, b.turn, side * 1.6 * s, 1.7 * s, 0.9 * s,
            0.09, 1.1 * s, 0.09, [110, 84, 58]);
          box(o, b.turn, side * 1.6 * s, 1.7 * s, -0.9 * s,
            0.09, 1.1 * s, 0.09, [110, 84, 58]);
        }
        // Striped canopy: alternating slabs of colour and cream.
        for (let i = 0; i < 5; i += 1) {
          const x = (-1.6 + i * 0.8) * s;
          box(o, b.turn, x, 2.85 * s, 0, 0.42 * s, 0.09, 1.35 * s,
            i % 2 ? b.roof : b.wall);
        }
        box(o, b.turn, -0.8 * s, 1.65 * s, 0.4 * s, 0.5 * s, 0.22 * s,
          0.5 * s, [232, 150, 70]);
        box(o, b.turn, 0.7 * s, 1.65 * s, -0.2 * s, 0.5 * s, 0.22 * s,
          0.5 * s, [120, 190, 90]);
        break;
      }
      case 'boat': {
        const bobY = Math.sin(state.time * 1.3 + b.x) * 0.14;
        const bo = [b.x, SEA_LEVEL + 0.15 + bobY, b.z];
        box(bo, b.turn, 0, 0.45 * s, 0, 1.0 * s, 0.45 * s, 2.6 * s, b.wall);
        box(bo, b.turn, 0, 0.95 * s, 2.2 * s, 0.55 * s, 0.3 * s, 0.7 * s, b.wall);
        cylinder([bo[0], bo[1] + 0.8 * s, bo[2]], 0.09 * s, 4.4 * s,
          [110, 84, 58], 6);
        const mastTop = place(bo, b.turn, 0, 5.0 * s, 0);
        const mastFoot = place(bo, b.turn, 0, 1.1 * s, 0);
        const boomEnd = place(bo, b.turn, 0, 1.3 * s, -2.3 * s);
        tri(mastTop, mastFoot, boomEnd, b.roof, { alpha: 0.96 });
        break;
      }
      case 'crates':
        box(o, b.turn, 0, 0.55 * s, 0, 0.55 * s, 0.55 * s, 0.55 * s, b.wall);
        box(o, b.turn, 0.9 * s, 0.45 * s, 0.3 * s, 0.45 * s, 0.45 * s,
          0.45 * s, b.roof);
        box(o, b.turn, 0.25 * s, 1.5 * s, -0.1 * s, 0.42 * s, 0.42 * s,
          0.42 * s, mix(b.wall, [255, 255, 255], 0.1));
        cylinder([b.x - 1.1 * s, b.h, b.z + 0.5 * s], 0.42 * s, 0.95 * s,
          [128, 92, 60], 8);
        break;
      case 'lamp': {
        cylinder(o, 0.09, 3.1, b.wall, 6);
        const lit = night > 0.3;
        box(o, 0, 0, 3.3, 0, 0.24, 0.3, 0.24,
          lit ? [255, 214, 120] : [190, 205, 215], { glow: lit });
        cone(o, 0.42, 0.34, [52, 58, 66], 6, 3.62);
        break;
      }
      case 'windmill': {
        blobShadow(b.x, b.z, 3.6 * s, 0.2);
        cylinder(o, 2.3 * s, 7.6 * s, b.wall, 10, 0, 1.55 * s);
        cone(o, 2.0 * s, 2.4 * s, b.roof, 10, 7.6 * s);
        box(o, b.turn, 0, 1.1 * s, 2.25 * s, 0.5 * s, 1.1 * s, 0.08,
          [96, 64, 42]);
        const win = night > 0.45 ? [255, 205, 110] : [140, 190, 220];
        box(o, b.turn, 0, 5.4 * s, 1.78 * s, 0.4 * s, 0.5 * s, 0.08, win,
          { glow: night > 0.45 });
        // Four sails turning slowly in the sea wind.
        const hub = place(o, b.turn, 0, 7.0 * s, 2.05 * s);
        const spin = state.time * 0.55;
        for (let i = 0; i < 4; i += 1) {
          const a = spin + (i * Math.PI) / 2;
          const tip = place(o, b.turn,
            Math.cos(a) * 4.6 * s, 7.0 * s + Math.sin(a) * 4.6 * s, 2.05 * s);
          const side = place(o, b.turn,
            Math.cos(a + 0.32) * 4.6 * s,
            7.0 * s + Math.sin(a + 0.32) * 4.6 * s, 2.05 * s);
          tri(hub, tip, side, [246, 240, 224]);
          tri(hub, side, tip, mix([246, 240, 224], [0, 0, 0], 0.18));
        }
        break;
      }
      case 'hay':
        cylinder(o, 0.95 * s, 1.5 * s, b.wall, 9, 0, 0.95 * s);
        cone(o, 0.98 * s, 0.5 * s, b.roof, 9, 1.5 * s);
        break;
      case 'fence':
        for (let i = -2; i <= 2; i += 1) {
          box(o, b.turn, i * 1.1 * s, 0.55 * s, 0, 0.09, 0.55 * s, 0.09,
            b.wall);
        }
        box(o, b.turn, 0, 0.85 * s, 0, 2.5 * s, 0.08, 0.06, b.roof);
        box(o, b.turn, 0, 0.45 * s, 0, 2.5 * s, 0.08, 0.06, b.roof);
        break;
      case 'pillar':
      case 'pillar-broken': {
        const hgt = (b.kind === 'pillar' ? 5.6 : 2.4) * s;
        box(o, b.turn, 0, 0.3, 0, 0.85, 0.3, 0.85, b.roof);
        cylinder(o, 0.58, hgt, b.wall, 8, 0.6, 0.5);
        if (b.kind === 'pillar') box(o, b.turn, 0, hgt + 0.85, 0, 0.8, 0.25, 0.8, b.roof);
        break;
      }
      case 'arch':
        box(o, b.turn, -2.6, 2.6, 0, 0.55, 2.6, 0.55, b.wall);
        box(o, b.turn, 2.6, 2.6, 0, 0.55, 2.6, 0.55, b.wall);
        box(o, b.turn, 0, 5.5, 0, 3.3, 0.5, 0.65, b.roof);
        box(o, b.turn, 0, 6.25, 0, 0.7, 0.35, 0.7, b.wall);
        break;
      case 'lighthouse': {
        blobShadow(b.x, b.z, 4.4 * s, 0.22);
        // Red and white bands up a tapered tower.
        const bands = 5;
        for (let i = 0; i < bands; i += 1) {
          const y0 = i * 2.5 * s;
          const r0 = (2.5 - i * 0.22) * s;
          const r1 = (2.5 - (i + 1) * 0.22) * s;
          cylinder(o, r0, 2.5 * s, i % 2 ? b.roof : b.wall, 12, y0, r1);
        }
        const topY = bands * 2.5 * s;
        cylinder(o, 1.75 * s, 0.35 * s, [52, 58, 66], 12, topY);
        const lampLit = state.beaconLit || night > 0.55;
        cylinder(o, 1.05 * s, 1.5 * s,
          lampLit ? [255, 224, 140] : [150, 180, 200], 10,
          topY + 0.35 * s, 1.05 * s);
        cone(o, 1.6 * s, 1.5 * s, b.roof, 10, topY + 1.85 * s);
        box(o, b.turn, 0, 1.1 * s, 2.45 * s, 0.5 * s, 1.1 * s, 0.09,
          [70, 50, 40]);
        if (state.beaconLit) {
          // Twin rotating beams once the beacon wakes.
          const lampPos = [b.x, b.h + topY + 1.1 * s, b.z];
          for (const flip of [0, Math.PI]) {
            const a = state.time * 0.7 + flip;
            const end = [b.x + Math.cos(a) * 95,
              b.h + topY - 6, b.z + Math.sin(a) * 95];
            const side = [b.x + Math.cos(a + 0.09) * 95,
              b.h + topY - 11, b.z + Math.sin(a + 0.09) * 95];
            tri(lampPos, end, side, [255, 232, 160],
              { glow: true, alpha: 0.42 });
          }
        }
        break;
      }
      case 'altar': {
        cylinder(o, 1.7, 0.5, b.wall, 9);
        cylinder(o, 1.15, 0.9, mix(b.wall, [255, 255, 255], 0.12), 9, 0.5);
        // Five sockets; recovered crystals appear in them.
        for (let i = 0; i < 5; i += 1) {
          const a = (i / 5) * Math.PI * 2 + 0.5;
          const sx = b.x + Math.cos(a) * 0.95;
          const sz = b.z + Math.sin(a) * 0.95;
          if (i < state.crystalsHeld) {
            octahedron([sx, b.h + 1.85, sz], 0.3, [125, 240, 226],
              state.time * 1.4 + i, 1.6);
          } else {
            cylinder([sx, b.h + 1.4, sz], 0.16, 0.22,
              [90, 96, 110], 6);
          }
        }
        break;
      }
      default:
        box(o, b.turn, 0, 1, 0, 1, 1, 1, b.wall);
    }
  }

  function drawSky(state) {
    const grad = ctx.createLinearGradient(0, 0, 0, viewH * 0.72);
    grad.addColorStop(0, css(sky.top));
    grad.addColorStop(1, css(sky.horizon));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, viewW, viewH);

    // Stars fade in with darkness.
    if (sky.darkness > 0.25) {
      ctx.fillStyle = '#eaf2ff';
      for (const star of stars) {
        const dir = [
          Math.cos(star.az) * Math.cos(star.el),
          Math.sin(star.el),
          Math.sin(star.az) * Math.cos(star.el),
        ];
        const p = project([
          cam.pos[0] + dir[0] * 380,
          cam.pos[1] + dir[1] * 380,
          cam.pos[2] + dir[2] * 380,
        ]);
        if (!p) continue;
        const tw = 0.55 + 0.45 * Math.sin(state.time * 2 + star.tw);
        ctx.globalAlpha = sky.darkness * tw;
        ctx.fillRect(p[0], p[1], star.size, star.size);
      }
      ctx.globalAlpha = 1;
    }

    // Sun or moon disc with a soft halo.
    const bodyPos = [
      cam.pos[0] + sky.sunDir[0] * 380,
      cam.pos[1] + sky.sunDir[1] * 380,
      cam.pos[2] + sky.sunDir[2] * 380,
    ];
    const bp = project(bodyPos);
    if (bp && sky.sunDir[1] > -0.05) {
      const warm = sky.isDay && sky.sunDir[1] < 0.35;
      const core = sky.isDay
        ? (warm ? '#ffb066' : '#fff3c4')
        : '#e8eef8';
      const halo = ctx.createRadialGradient(bp[0], bp[1], 4, bp[0], bp[1], 90);
      halo.addColorStop(0, sky.isDay ? 'rgba(255,214,130,0.75)' : 'rgba(190,210,245,0.5)');
      halo.addColorStop(1, 'rgba(255,214,130,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(bp[0] - 90, bp[1] - 90, 180, 180);
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(bp[0], bp[1], sky.isDay ? 30 : 22, 0, Math.PI * 2);
      ctx.fill();
      if (!sky.isDay) {
        ctx.fillStyle = css(sky.top);
        ctx.beginPath();
        ctx.arc(bp[0] + 10, bp[1] - 6, 19, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Clouds: flat storybook puffs drifting east, greyer in rain.
    const cloudColour = mix([248, 250, 252], [96, 108, 128],
      clamp(state.rain + sky.darkness * 0.75, 0, 1));
    ctx.fillStyle = css(cloudColour, 0.88);
    for (const cloud of clouds) {
      const cx = ((cloud.x + state.time * cloud.drift + 230) % 460) - 230;
      const p = project([cx, cloud.y, cloud.z]);
      if (!p) continue;
      const w = (cloud.w / p[2]) * viewH * 0.62;
      if (w < 8 || w > 900) continue;
      const hgt = w * 0.3;
      ctx.beginPath();
      ctx.ellipse(p[0], p[1], w * 0.5, hgt * 0.55, 0, 0, Math.PI * 2);
      ctx.ellipse(p[0] - w * 0.28, p[1] + hgt * 0.18, w * 0.32, hgt * 0.42, 0, 0, Math.PI * 2);
      ctx.ellipse(p[0] + w * 0.3, p[1] + hgt * 0.14, w * 0.34, hgt * 0.46, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawSea(state) {
    // Concentric rings give the water a gentle stepped sparkle.
    const rings = [
      [118, [46, 128, 168]], [150, [40, 116, 160]], [200, [34, 104, 152]],
      [280, [30, 94, 144]], [420, [28, 86, 136]],
    ];
    let inner = 60;
    for (const [outer, colour] of rings) {
      const seg = 36;
      for (let i = 0; i < seg; i += 1) {
        const a1 = (i / seg) * Math.PI * 2;
        const a2 = ((i + 1) / seg) * Math.PI * 2;
        const wobble = Math.sin(state.time * 1.6 + i * 1.7) * 0.05;
        quad(
          [Math.cos(a1) * inner, SEA_LEVEL + wobble, Math.sin(a1) * inner],
          [Math.cos(a2) * inner, SEA_LEVEL - wobble, Math.sin(a2) * inner],
          [Math.cos(a2) * outer, SEA_LEVEL, Math.sin(a2) * outer],
          [Math.cos(a1) * outer, SEA_LEVEL, Math.sin(a1) * outer],
          colour, { normal: [0, 1, 0] });
      }
      inner = outer;
    }
  }

  function shade(p) {
    let colour = p.colour;
    if (!p.glow && !p.flat) {
      let light = sky.ambient;
      if (p.normal) {
        const dot = Math.max(0,
          p.normal[0] * sky.sunDir[0] +
          p.normal[1] * sky.sunDir[1] +
          p.normal[2] * sky.sunDir[2]);
        light += dot * sky.sunPower * 0.55;
      }
      colour = colour.map((v) => v * light);
      // Rain greys the world a little.
      if (stateRain > 0) {
        const grey = (colour[0] + colour[1] + colour[2]) / 3;
        colour = colour.map((v) => lerp(v, grey * 0.92, stateRain * 0.35));
      }
    }
    const fogT = clamp((p.depth - 55) / 190, 0, 0.92);
    if (fogT > 0 && !p.glow) colour = mix(colour, fogColour, fogT);
    return css(colour, p.alpha);
  }

  let stateRain = 0;

  function paint() {
    polys.sort((a, b) => b.depth - a.depth);
    for (const p of polys) {
      const screen = [];
      let ok = true;
      for (const pt of p.pts) {
        const s = project(pt);
        if (!s) { ok = false; break; }
        screen.push(s);
      }
      if (!ok) continue;
      ctx.beginPath();
      ctx.moveTo(screen[0][0], screen[0][1]);
      for (let i = 1; i < screen.length; i += 1) {
        ctx.lineTo(screen[i][0], screen[i][1]);
      }
      ctx.closePath();
      ctx.fillStyle = shade(p);
      ctx.fill();
    }
    polys = [];
  }

  function drawRain(state) {
    if (state.rain <= 0.02) return;
    ctx.strokeStyle = `rgba(190,220,245,${0.16 + state.rain * 0.3})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    const rng = forkRng(`rain${Math.floor(state.time * 14)}`);
    const drops = Math.floor(240 * state.rain);
    for (let i = 0; i < drops; i += 1) {
      const x = rng() * viewW;
      const y = rng() * viewH;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 5, y + 17);
    }
    ctx.stroke();
  }

  // state: {time, hour, rain, camera:{pos,yaw,pitch,dist}, player,
  //   islanders, wisps, crystals, crystalsHeld, beaconLit}
  function draw(state) {
    viewW = canvas.width;
    viewH = canvas.height;
    sky = skyAt(state.hour);
    stateRain = state.rain;
    fogColour = mix(sky.horizon, [150, 168, 186], state.rain * 0.55);

    const c = state.camera;
    const target = c.target;
    const cp = Math.cos(c.pitch);
    const pos = [
      target[0] - Math.sin(c.yaw) * cp * c.dist,
      target[1] + Math.sin(c.pitch) * c.dist,
      target[2] - Math.cos(c.yaw) * cp * c.dist,
    ];
    // Never let the camera sink under the island.
    pos[1] = Math.max(pos[1], heightAt(pos[0], pos[2]) + 1.6);
    const fwdRaw = [target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]];
    const fl = Math.hypot(...fwdRaw) || 1;
    const fwd = fwdRaw.map((v) => v / fl);
    let right = [fwd[2], 0, -fwd[0]];
    const rl = Math.hypot(...right) || 1;
    right = right.map((v) => v / rl);
    // Screen-right should be fwd x up; fix the sign once here.
    right = [-right[0], 0, -right[2]];
    const up = [
      right[1] * fwd[2] - right[2] * fwd[1],
      right[2] * fwd[0] - right[0] * fwd[2],
      right[0] * fwd[1] - right[1] * fwd[0],
    ];
    cam = { pos, fwd, right, up, fov: 1.08 };

    drawSky(state);
    polys = [];
    drawSea(state);

    // Terrain, culled by distance from the camera.
    for (const face of terrain) {
      const dx = face.centre[0] - pos[0];
      const dz = face.centre[2] - pos[2];
      if (dx * dx + dz * dz > 210 * 210) continue;
      poly(face.pts, face.colour, { normal: face.normal });
    }

    // Vegetation and rocks, distance-culled.
    for (const t of trees) {
      const dx = t.x - pos[0];
      const dz = t.z - pos[2];
      const d2 = dx * dx + dz * dz;
      if (d2 > 150 * 150) continue;
      // A pine right against the lens would fill the screen; the
      // camera slips past near trees instead of through them.
      if (d2 < 4.2 * 4.2) continue;
      tree(t);
    }
    for (const r of rocks) {
      const dx = r.x - pos[0];
      const dz = r.z - pos[2];
      if (dx * dx + dz * dz > 130 * 130) continue;
      octahedron([r.x, r.h + 0.35 * r.scale, r.z], 0.85 * r.scale,
        [142, 144, 148], r.turn, 0.72);
    }

    for (const b of props) building(b, state);

    // Tide crystals: bobbing, spinning, with a beacon of light so
    // the goal is visible across a valley.
    for (const crystal of state.crystals) {
      if (crystal.taken) continue;
      const bob = Math.sin(state.time * 2 + crystal.x) * 0.22;
      const cy = heightAt(crystal.x, crystal.z) + 1.7 + bob;
      octahedron([crystal.x, cy, crystal.z], 0.55, [125, 240, 226],
        state.time * 1.8, 1.7);
      const beamTop = [crystal.x, cy + 16, crystal.z];
      tri([crystal.x - 0.5, cy, crystal.z],
        [crystal.x + 0.5, cy, crystal.z], beamTop,
        [150, 245, 232], { glow: true, alpha: 0.16 });
      blobShadow(crystal.x, crystal.z, 1.0, 0.2);
    }

    // Islanders idle at their posts, turning to face the hero.
    for (const npc of state.islanders) {
      person(
        { x: npc.x, y: heightAt(npc.x, npc.z), z: npc.z, yaw: npc.yaw },
        {
          coat: npc.coat, hat: npc.hat, skin: npc.skin,
          walkPhase: state.time * 1.6 + npc.x, moving: false,
          attack: 0, lantern: false,
        });
      // A soft gold marker so talkable people read from afar.
      const my = heightAt(npc.x, npc.z) + 2.75 +
        Math.sin(state.time * 2.4 + npc.z) * 0.12;
      octahedron([npc.x, my, npc.z], 0.17, [255, 215, 106],
        state.time * 2.2, 1.5);
    }

    // Storm-wisps: violet storm-spirits with bright cores.
    for (const wisp of state.wisps) {
      if (!wisp.alive) continue;
      const wy = heightAt(wisp.x, wisp.z) + 1.5 +
        Math.sin(state.time * 3 + wisp.phase) * 0.3;
      octahedron([wisp.x, wy, wisp.z], 0.52, [128, 92, 220],
        state.time * 3 + wisp.phase, 1.25);
      octahedron([wisp.x, wy + 0.1, wisp.z], 0.24, [225, 205, 255],
        -state.time * 4, 1.2);
      blobShadow(wisp.x, wisp.z, 0.55, 0.3);
    }

    // The hero, lantern in hand.
    person(state.player, {
      coat: [38, 120, 128],
      hat: [198, 64, 52],
      skin: [236, 190, 152],
      scarf: [255, 215, 106],
      walkPhase: state.player.walkPhase,
      moving: state.player.moving,
      attack: state.player.attack,
      lantern: true,
    });

    paint();
    drawRain(state);

    // Gentle vignette to seat the HUD.
    const vig = ctx.createRadialGradient(
      viewW / 2, viewH / 2, viewH * 0.42,
      viewW / 2, viewH / 2, viewH * 0.95);
    vig.addColorStop(0, 'rgba(4,12,20,0)');
    vig.addColorStop(1, 'rgba(4,12,20,0.34)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, viewW, viewH);
  }

  return { draw, project: (p) => project(p) };
}
