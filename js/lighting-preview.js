import { OFF, hsvToRgb, isOff, keyToLed, ledPoints } from "./colors.js";
import { displayScale, previewFrame, withRipple } from "./effects.js";

const hitMemory = 8;
const hitLifetime = 3200;
const staticRippleAge = 260;

export function reducedMotion() {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function scaled(rgb, scale) {
  return rgb.map((channel) => Math.round(channel * scale));
}

function mixed(from, to, amount) {
  return from.map((channel, i) => Math.round(channel + (to[i] - channel) * amount));
}

export function ledCss(entry, scale) {
  const base = isOff(entry.color) ? [0, 0, 0] : hsvToRgb(entry.color);
  const rgb = entry.wave ? mixed(base, hsvToRgb(entry.wave), entry.strength) : base;
  if (rgb.every((channel) => channel < 6)) return null;
  return `rgb(${scaled(rgb, scale).join(" ")})`;
}

function keyHit(keyIndex, time) {
  const led = keyToLed[keyIndex];
  return { led, x: ledPoints[led].x, y: ledPoints[led].y, time };
}

function recentHits(hits, time) {
  return hits.filter((hit) => time - hit.time < hitLifetime).slice(-hitMemory);
}

export function createLedAnimator({ getState, paint }) {
  let hits = [];
  let frame = 0;
  let running = false;
  let staticTime = 0;

  function draw(time) {
    const state = getState();
    hits = recentHits(hits, time);
    const entries = previewFrame({ ...state, time, hits });
    const scale = displayScale(state.settings.brightness);
    paint(keyToLed.map((led) => ledCss(entries[led], scale)));
  }

  function loop(time) {
    if (!running) return;
    draw(time);
    frame = requestAnimationFrame(loop);
  }

  function start() {
    if (running) return;
    running = true;
    if (reducedMotion()) return draw(staticTime);
    frame = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    cancelAnimationFrame(frame);
  }

  function hit(keyIndex) {
    if (!reducedMotion()) {
      hits = [...hits, keyHit(keyIndex, performance.now())];
      return;
    }
    hits = [keyHit(keyIndex, staticTime - staticRippleAge)];
    draw(staticTime);
    setTimeout(() => {
      hits = [];
      if (running) draw(staticTime);
    }, 900);
  }

  function refresh() {
    if (running && reducedMotion()) draw(staticTime);
  }

  return { start, stop, hit, refresh, hitCount: () => hits.length };
}

export function createRipplePlayer({ getRipple, getLayerColors, paint }) {
  let hits = [];
  let frame = 0;

  function draw(time) {
    hits = recentHits(hits, time);
    const layerByLed = keyToLed.reduce((byLed, led, key) => Object.assign(byLed, { [led]: getLayerColors()[key] }), Array(72).fill(OFF));
    const entries = withRipple(layerByLed, layerByLed, getRipple(), hits, time);
    paint(keyToLed.map((led) => (entries[led].wave ? { color: ledCss({ color: entries[led].wave, wave: null }, 1), strength: entries[led].strength } : null)));
    return entries.some((entry) => entry.wave);
  }

  function loop(time) {
    if (draw(time) || hits.some((hit) => time - hit.time < 400)) frame = requestAnimationFrame(loop);
    else paint(Array(72).fill(null));
  }

  function hit(keyIndex) {
    if (!getRipple().enabled) return;
    cancelAnimationFrame(frame);
    if (reducedMotion()) {
      const now = performance.now();
      hits = [keyHit(keyIndex, now - staticRippleAge)];
      draw(now);
      return setTimeout(() => paint(Array(72).fill(null)), 700);
    }
    hits = [...hits, keyHit(keyIndex, performance.now())];
    frame = requestAnimationFrame(loop);
  }

  return { hit };
}
