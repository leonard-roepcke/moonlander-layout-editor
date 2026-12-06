import { OFF, isOff, keyToLed, ledPoints } from "./colors.js";
import { maxBrightness, rippleStrength } from "./lighting.js";

const center = { x: 120, y: 36 };
const reactiveLifetime = 1100;

function wrapHue(hue) {
  return ((Math.round(hue) % 256) + 256) % 256;
}

function phase(time, speed) {
  return (time * Math.max(speed, 8)) / 1024;
}

function noise(seed) {
  const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return value - Math.floor(value);
}

function age(hit, time) {
  return time - hit.time;
}

function liveHits(hits, time, lifetime = reactiveLifetime) {
  return hits.filter((hit) => age(hit, time) >= 0 && age(hit, time) < lifetime);
}

function strongestHit(hits, time, strength) {
  return liveHits(hits, time).reduce((best, hit) => Math.max(best, strength(hit, 1 - age(hit, time) / reactiveLifetime)), 0);
}

function distance(point, other) {
  return Math.hypot(point.x - other.x, point.y - other.y);
}

function ringStrength(point, hit, fade, time) {
  const radius = age(hit, time) * 0.22;
  return Math.max(0, 1 - Math.abs(distance(point, hit) - radius) / 14) * fade;
}

const animated = {
  SOLID_COLOR: (context) => [context.hue, context.saturation, 255],
  BREATHING: (context) => [context.hue, context.saturation, Math.round(255 * (0.55 + 0.45 * Math.sin(phase(context.time, context.speed) / 12)))],
  CYCLE_ALL: (context) => [wrapHue(phase(context.time, context.speed)), context.saturation, 255],
  CYCLE_LEFT_RIGHT: (context) => [wrapHue(context.point.x - phase(context.time, context.speed)), context.saturation, 255],
  RAINBOW_MOVING_CHEVRON: (context) => [wrapHue(Math.abs(context.point.y - center.y) * 1.5 + context.point.x - phase(context.time, context.speed)), context.saturation, 255],
  CYCLE_OUT_IN: (context) => [wrapHue(distance(context.point, center) * 3 - phase(context.time, context.speed)), context.saturation, 255],
  HUE_WAVE: (context) => [wrapHue(context.hue + 24 * Math.sin((context.point.x - phase(context.time, context.speed) * 2) / 20)), context.saturation, 255],
  RAINDROPS: (context) => [wrapHue(context.hue + (noise(context.led * 7 + Math.floor(context.time / 600 + noise(context.led) * 9)) - 0.5) * 120), context.saturation, 255],
  STARLIGHT: (context) => [context.hue, context.saturation, Math.round(255 * Math.max(0.12, Math.sin(context.time / 700 + noise(context.led) * 40) ** 8))],
  DIGITAL_RAIN: (context) => digitalRain(context),
  TYPING_HEATMAP: (context) => heatmap(context),
  SOLID_REACTIVE_SIMPLE: (context) => [context.hue, context.saturation, Math.round(255 * strongestHit(context.hits, context.time, (hit, fade) => (hit.led === context.led ? fade : 0)))],
  SOLID_REACTIVE: (context) => [wrapHue(context.hue + 128 * strongestHit(context.hits, context.time, (hit, fade) => (hit.led === context.led ? fade : 0))), context.saturation, 255],
  SOLID_REACTIVE_WIDE: (context) => [context.hue, context.saturation, Math.round(255 * strongestHit(context.hits, context.time, (hit, fade) => Math.max(0, 1 - distance(context.point, hit) / 40) * fade))],
  SOLID_REACTIVE_CROSS: (context) => [context.hue, context.saturation, Math.round(255 * strongestHit(context.hits, context.time, (hit, fade) => (Math.abs(context.point.x - hit.x) < 6 || Math.abs(context.point.y - hit.y) < 6 ? fade : 0)))],
  SOLID_REACTIVE_NEXUS: (context) => [context.hue, context.saturation, Math.round(255 * strongestHit(context.hits, context.time, (hit, fade) => nexus(context, hit, fade)))],
  SPLASH: (context) => splash(context, true),
  MULTISPLASH: (context) => splash(context, true),
  SOLID_SPLASH: (context) => splash(context, false),
};

function nexus(context, hit, fade) {
  const reach = age(hit, context.time) * 0.25;
  const onRow = Math.abs(context.point.y - hit.y) < 6 && Math.abs(Math.abs(context.point.x - hit.x) - reach) < 14;
  const onColumn = Math.abs(context.point.x - hit.x) < 6 && Math.abs(Math.abs(context.point.y - hit.y) - reach) < 14;
  return onRow || onColumn ? fade : 0;
}

function splash(context, rainbow) {
  const strength = strongestHit(context.hits, context.time, (hit, fade) => ringStrength(context.point, hit, fade, context.time));
  const hue = rainbow ? wrapHue(context.hue + strength * 160) : context.hue;
  return [hue, context.saturation, Math.round(255 * strength)];
}

function digitalRain(context) {
  const column = Math.round(context.point.x / 16);
  const fall = ((context.time / (24 - Math.min(20, context.speed / 14)) + noise(column) * 400) % 160) - 40;
  const behind = fall - context.point.y;
  if (behind < 0 || behind > 48) return OFF;
  return behind < 6 ? [85, 120, 255] : [85, 255, Math.round(255 * (1 - behind / 48))];
}

function heatmap(context) {
  const heat = liveHits(context.hits, context.time, 3000).reduce((total, hit) => total + Math.max(0, 1 - distance(context.point, hit) / 30) * (1 - age(hit, context.time) / 3000), 0);
  return heat <= 0.02 ? OFF : [wrapHue(170 - Math.min(1, heat) * 170), 255, Math.round(120 + Math.min(1, heat) * 135)];
}

function effectFrame(settings, time, hits) {
  const effect = animated[settings.effect] ?? animated.SOLID_COLOR;
  return ledPoints.map((point, led) => effect({ point, led, time, hits, hue: settings.hue, saturation: settings.saturation, speed: settings.speed }));
}

function layerFrame(layerColors) {
  return keyToLed.reduce((frame, led, key) => Object.assign(frame, { [led]: layerColors[key] }), Array(72).fill(OFF));
}

function rippleWave(ripple, base) {
  if (ripple.color === "complementary") return isOff(base) ? [0, 0, 255] : [wrapHue(base[0] + 128), base[1], 255];
  if (ripple.color === "custom") return [ripple.hue, ripple.saturation, 255];
  return [0, 0, 255];
}

export function withRipple(frame, layerFrameColors, ripple, hits, time) {
  if (!ripple.enabled || !hits.length) return frame.map((color) => ({ color, wave: null, strength: 0 }));
  return frame.map((color, led) => {
    const strength = rippleStrength(ledPoints[led], hits, time, ripple);
    const base = layerFrameColors ? layerFrameColors[led] : OFF;
    if (!strength || (ripple.skipUnlit && isOff(base))) return { color, wave: null, strength: 0 };
    return { color, wave: rippleWave(ripple, base), strength: strength / 255 };
  });
}

export function previewFrame({ settings, layerColors, layerHasCase, time, hits }) {
  const useLayer = settings.layerColors && layerHasCase;
  const layerColorsByLed = useLayer ? layerFrame(layerColors) : null;
  const base = useLayer ? layerColorsByLed : effectFrame(settings, time, hits);
  return withRipple(base, layerColorsByLed, settings.ripple, hits, time);
}

export function displayScale(brightness) {
  return Math.max(0.25, Math.min(1, brightness / maxBrightness));
}
