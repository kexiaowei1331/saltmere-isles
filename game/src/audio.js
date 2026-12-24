// audio.js — every sound in Saltmere Isles is synthesized.
//
// Waves and wind are filtered noise with slow swells; bells, chimes
// and the little win/lose phrases are plain oscillators. No audio
// files, no network, and nothing starts until the player clicks, so
// the browser's autoplay rules are respected.

import { forkRng } from './rng.js';

export function createAudio() {
  const rng = forkRng('audio');
  let ctx = null;
  let master = null;
  let waveGain = null;
  let windGain = null;
  let muted = false;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.85;
    master.connect(ctx.destination);
    startAmbience();
    return true;
  }

  function noiseBuffer(seconds) {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i += 1) {
      // Pinkish noise: white noise through a one-pole lowpass.
      const white = rng() * 2 - 1;
      last = last * 0.96 + white * 0.04;
      data[i] = last * 3.2;
    }
    return buffer;
  }

  function loopNoise(filterType, freq, q) {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer(4);
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(master);
    source.start();
    return { filter, gain };
  }

  function startAmbience() {
    const waves = loopNoise('lowpass', 520, 0.4);
    waveGain = waves.gain;
    waveGain.gain.value = 0.16;
    // Slow swell, like surf breathing on the harbour wall.
    const swell = ctx.createOscillator();
    swell.frequency.value = 0.09;
    const swellDepth = ctx.createGain();
    swellDepth.gain.value = 0.07;
    swell.connect(swellDepth).connect(waveGain.gain);
    swell.start();

    const wind = loopNoise('bandpass', 740, 0.7);
    windGain = wind.gain;
    windGain.gain.value = 0.035;
    const gust = ctx.createOscillator();
    gust.frequency.value = 0.05;
    const gustDepth = ctx.createGain();
    gustDepth.gain.value = 260;
    gust.connect(gustDepth).connect(wind.filter.frequency);
    gust.start();
  }

  // rain 0..1, altitude raises the wind, shore nearness the waves.
  function setAmbience(rain, altitude, shore) {
    if (!ctx) return;
    const t = ctx.currentTime;
    waveGain.gain.setTargetAtTime(0.05 + shore * 0.16, t, 0.6);
    windGain.gain.setTargetAtTime(
      0.025 + rain * 0.11 + Math.max(0, altitude) * 0.004, t, 0.6);
  }

  function tone(freq, start, dur, type = 'sine', vol = 0.2, slideTo = null) {
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + dur);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(vol, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain).connect(master);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }

  function bell(freq = 660, vol = 0.16) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    tone(freq, t, 1.6, 'sine', vol);
    tone(freq * 2.76, t, 0.7, 'sine', vol * 0.35);
    tone(freq * 5.4, t, 0.3, 'sine', vol * 0.12);
  }

  return {
    unlock() { ensure(); },
    setAmbience,
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.85;
      return muted;
    },
    step() {
      if (!ctx) return;
      tone(90 + rng() * 30, ctx.currentTime, 0.09, 'triangle', 0.05);
    },
    jump() {
      if (!ctx) return;
      tone(300, ctx.currentTime, 0.18, 'sine', 0.08, 520);
    },
    swing() {
      if (!ctx) return;
      tone(900, ctx.currentTime, 0.16, 'sawtooth', 0.035, 240);
    },
    hit() {
      if (!ctx) return;
      tone(160, ctx.currentTime, 0.22, 'square', 0.1, 70);
    },
    hurt() {
      if (!ctx) return;
      tone(220, ctx.currentTime, 0.3, 'sawtooth', 0.11, 110);
    },
    crystal(count) {
      if (!ensure()) return;
      const t = ctx.currentTime;
      const base = 620 * Math.pow(1.122, count);
      tone(base, t, 0.9, 'sine', 0.2);
      tone(base * 1.5, t + 0.12, 1.1, 'sine', 0.18);
      tone(base * 2, t + 0.24, 1.4, 'sine', 0.14);
    },
    discover() { bell(784, 0.14); },
    talk() {
      if (!ctx) return;
      tone(520, ctx.currentTime, 0.12, 'triangle', 0.07, 640);
    },
    thunder() {
      if (!ctx) return;
      const source = ctx.createBufferSource();
      source.buffer = noiseBuffer(2.5);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420, ctx.currentTime);
      filter.frequency.exponentialRampToValueAtTime(70, ctx.currentTime + 2.2);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.32, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 2.4);
      source.connect(filter).connect(gain).connect(master);
      source.start();
    },
    beacon() {
      if (!ensure()) return;
      const t = ctx.currentTime;
      [523, 659, 784, 1046].forEach((f, i) => {
        tone(f, t + i * 0.22, 1.8, 'sine', 0.18);
        tone(f * 2.76, t + i * 0.22, 0.8, 'sine', 0.05);
      });
    },
    win() {
      if (!ensure()) return;
      const t = ctx.currentTime;
      [392, 523, 659, 784, 1046, 1318].forEach((f, i) => {
        tone(f, t + i * 0.17, 1.5, 'triangle', 0.17);
      });
    },
    lose() {
      if (!ensure()) return;
      const t = ctx.currentTime;
      [440, 415, 349, 262].forEach((f, i) => {
        tone(f, t + i * 0.34, 1.4, 'sine', 0.16);
      });
    },
  };
}
