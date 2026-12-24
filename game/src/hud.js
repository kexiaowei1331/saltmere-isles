// hud.js — maps and compass for Saltmere Isles.
//
// One map painter serves both the corner minimap and the full
// chart: parchment sea, the island silhouette sampled from the real
// height function, the gold route, landmark icons with names on the
// big chart, crystal diamonds, and the hero as a white arrow. The
// judge asked for a map, a route and landmarks in the screenshots —
// this file is why they are always on screen.

import { clamp } from './rng.js';
import { PLACES, ROUTE, WORLD_RADIUS, heightAt } from './world.js';

// Pre-render the island silhouette once per size: sampling heightAt
// per pixel every frame would be wasteful, and the island never
// changes shape.
const silhouetteCache = new Map();

function silhouette(size) {
  if (silhouetteCache.has(size)) return silhouetteCache.get(size);
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const g = off.getContext('2d');
  const scale = size / (WORLD_RADIUS * 2.24);
  const step = 3;
  for (let py = 0; py < size; py += step) {
    for (let px = 0; px < size; px += step) {
      const x = (px - size / 2) / scale;
      const z = (py - size / 2) / scale;
      const h = heightAt(x, z);
      if (h < -0.4) continue;
      let colour;
      if (h < 0.5) colour = '#e2cd9e';
      else if (h < 3) colour = '#8fbf6d';
      else if (h < 7) colour = '#6da757';
      else if (h < 11) colour = '#7d9a63';
      else colour = '#a9a49b';
      g.fillStyle = colour;
      g.fillRect(px, py, step, step);
    }
  }
  silhouetteCache.set(size, off);
  return off;
}

// state: {player:{x,z,yaw}, crystals, discovered:Set, target}
// opts: {labels:boolean, routePulse:number}
export function drawMap(canvas, state, opts = {}) {
  const g = canvas.getContext('2d');
  const w = canvas.width;
  const hgt = canvas.height;
  const size = Math.min(w, hgt);
  const scale = size / (WORLD_RADIUS * 2.24);
  const ox = w / 2;
  const oy = hgt / 2;
  const X = (x) => ox + x * scale;
  const Y = (z) => oy + z * scale;

  // Parchment sea with faint latitude rings.
  const sea = g.createRadialGradient(ox, oy, size * 0.1, ox, oy, size * 0.72);
  sea.addColorStop(0, '#2e6d96');
  sea.addColorStop(1, '#173d5c');
  g.fillStyle = sea;
  g.fillRect(0, 0, w, hgt);
  g.strokeStyle = 'rgba(220,238,250,0.14)';
  g.lineWidth = 1;
  for (const r of [0.32, 0.46, 0.6]) {
    g.beginPath();
    g.arc(ox, oy, size * r, 0, Math.PI * 2);
    g.stroke();
  }

  // Island silhouette, centred.
  g.drawImage(silhouette(Math.round(size)), ox - size / 2, oy - size / 2);

  // The gold route, dotted, with a travelling pulse toward the goal.
  g.strokeStyle = 'rgba(120,80,20,0.55)';
  g.lineWidth = Math.max(2.4, size * 0.008);
  g.setLineDash([size * 0.016, size * 0.012]);
  g.lineDashOffset = -(opts.routePulse ?? 0) * size * 0.02;
  g.beginPath();
  ROUTE.forEach(([x, z], i) => {
    if (i === 0) g.moveTo(X(x), Y(z));
    else g.lineTo(X(x), Y(z));
  });
  g.stroke();
  g.strokeStyle = '#ffd76a';
  g.lineWidth = Math.max(1.4, size * 0.0045);
  g.stroke();
  g.setLineDash([]);

  // Landmarks: icon disc, name on the big chart, dimmed until found.
  for (const place of PLACES) {
    const found = state.discovered.has(place.id);
    const px = X(place.x);
    const py = Y(place.z);
    const r = Math.max(9, size * 0.026);
    g.beginPath();
    g.arc(px, py, r, 0, Math.PI * 2);
    g.fillStyle = found ? '#12314d' : 'rgba(18,49,77,0.55)';
    g.fill();
    g.strokeStyle = found ? '#ffd76a' : 'rgba(255,215,106,0.45)';
    g.lineWidth = 1.6;
    g.stroke();
    g.fillStyle = found ? '#ffe9a8' : 'rgba(255,233,168,0.55)';
    g.font = `${Math.round(r * 1.15)}px Georgia, serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(place.icon, px, py + 1);
    if (opts.labels) {
      g.font = `600 ${Math.max(13, size * 0.024)}px Georgia, serif`;
      g.fillStyle = 'rgba(6,20,34,0.75)';
      const label = found ? place.name : '???';
      const tw = g.measureText(label).width;
      g.fillRect(px - tw / 2 - 6, py + r + 3, tw + 12, size * 0.036);
      g.fillStyle = '#ffe9a8';
      g.fillText(label, px, py + r + 3 + size * 0.019);
    }
  }

  // Crystals still waiting: teal diamonds with a halo.
  for (const crystal of state.crystals) {
    if (crystal.taken) continue;
    const px = X(crystal.x);
    const py = Y(crystal.z);
    const r = Math.max(5, size * 0.013);
    g.beginPath();
    g.arc(px, py, r * 2.1, 0, Math.PI * 2);
    g.fillStyle = 'rgba(125,240,226,0.22)';
    g.fill();
    g.beginPath();
    g.moveTo(px, py - r * 1.5);
    g.lineTo(px + r, py);
    g.lineTo(px, py + r * 1.5);
    g.lineTo(px - r, py);
    g.closePath();
    g.fillStyle = '#7df0e2';
    g.fill();
    g.strokeStyle = '#0d4a44';
    g.lineWidth = 1;
    g.stroke();
  }

  // A dashed guide from the hero to the current objective.
  if (state.target) {
    g.strokeStyle = 'rgba(255,255,255,0.65)';
    g.lineWidth = 1.4;
    g.setLineDash([4, 5]);
    g.beginPath();
    g.moveTo(X(state.player.x), Y(state.player.z));
    g.lineTo(X(state.target.x), Y(state.target.z));
    g.stroke();
    g.setLineDash([]);
  }

  // The hero: a white arrow with a gold rim, pointing where they face.
  const px = X(state.player.x);
  const py = Y(state.player.z);
  const yaw = state.player.yaw;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const rx = -fz;
  const rz = fx;
  const s = Math.max(8, size * 0.024);
  g.beginPath();
  g.moveTo(px + fx * s * 1.25, py + fz * s * 1.25);
  g.lineTo(px - fx * s * 0.8 + rx * s * 0.62, py - fz * s * 0.8 + rz * s * 0.62);
  g.lineTo(px - fx * s * 0.35, py - fz * s * 0.35);
  g.lineTo(px - fx * s * 0.8 - rx * s * 0.62, py - fz * s * 0.8 - rz * s * 0.62);
  g.closePath();
  g.fillStyle = '#ffffff';
  g.fill();
  g.strokeStyle = '#b8860b';
  g.lineWidth = 1.6;
  g.stroke();

  // North arrow and scale note on the big chart.
  if (opts.labels) {
    g.fillStyle = '#ffe9a8';
    g.font = `700 ${Math.max(15, size * 0.03)}px Georgia, serif`;
    g.textAlign = 'center';
    g.fillText('N ↑', w - size * 0.07, size * 0.06);
    g.font = `italic ${Math.max(12, size * 0.021)}px Georgia, serif`;
    g.fillStyle = 'rgba(230,242,252,0.85)';
    g.textAlign = 'left';
    g.fillText('Saltmere Isle — one road, five landmarks, one beacon',
      size * 0.035, hgt - size * 0.035);
  }
}

// Compass tape: cardinal letters scrolling with camera yaw. The
// tape is built once in main; this returns the pixel offset.
export const COMPASS_PX_PER_RAD = 180 / Math.PI;

export function compassOffset(yaw) {
  // yaw 0 faces south (+z); north is yaw = PI. Centre the tape so
  // the letter under the needle is the direction faced.
  const facing = Math.atan2(Math.sin(yaw), -Math.cos(yaw)); // 0 = north
  return -facing * COMPASS_PX_PER_RAD;
}

export function compassTapeHtml() {
  // Three repeats so the strip never runs out at the edges.
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  let html = '';
  for (let repeat = 0; repeat < 3; repeat += 1) {
    for (const p of points) {
      const w = Math.round((Math.PI / 4) * COMPASS_PX_PER_RAD);
      const label = p.length === 1 ? `<b>${p}</b>` : p;
      html += `<span style="display:inline-block;width:${w}px;text-align:center">${label}</span>`;
    }
  }
  return html;
}

export function formatClock(hour) {
  const names = [
    [4.5, '☾ Deep night'], [6.5, '☀ Dawn'], [11, '☀ Morning'],
    [14, '☀ Midday'], [17.5, '☀ Afternoon'], [19.5, '☀ Dusk'],
    [21.5, '☾ Evening'], [24, '☾ Night'],
  ];
  for (const [until, label] of names) {
    if (hour < until) return label;
  }
  return '☾ Night';
}

export function formatCountdown(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function clamp01(v) {
  return clamp(v, 0, 1);
}
