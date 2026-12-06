import { parseKeycode } from "./keycode.js";

export const LED_COUNT = 72;
export const OFF = Object.freeze([0, 0, 0]);

export const keyToLed = [
  0, 5, 10, 15, 20, 25, 29, 65, 61, 56, 51, 46, 41, 36,
  1, 6, 11, 16, 21, 26, 30, 66, 62, 57, 52, 47, 42, 37,
  2, 7, 12, 17, 22, 27, 31, 67, 63, 58, 53, 48, 43, 38,
  3, 8, 13, 18, 23, 28, 64, 59, 54, 49, 44, 39,
  4, 9, 14, 19, 24, 35, 71, 60, 55, 50, 45, 40,
  32, 33, 34, 70, 69, 68,
];

export const ledToKey = keyToLed.reduce((inverse, led, key) => Object.assign(inverse, { [led]: key }), Array(LED_COUNT).fill(0));

const leftColumnX = [0, 16, 32, 48, 64, 80, 96];
const leftColumnY = [4, 3, 1, 0, 1, 3, 4];
const leftThumbPoints = [[88, 69], [100, 80], [112, 91], [108, 69]];

function leftHalfPoints() {
  const points = [];
  leftColumnX.forEach((x, column) => {
    const rows = column < 5 ? 5 : column === 5 ? 4 : 3;
    for (let row = 0; row < rows; row++) points.push({ x, y: leftColumnY[column] + row * 16 });
  });
  return [...points, ...leftThumbPoints.map(([x, y]) => ({ x, y }))];
}

export const ledPoints = [...leftHalfPoints(), ...leftHalfPoints().map((point) => ({ x: 240 - point.x, y: point.y }))];

export function isOff(color) {
  return !color || (color[0] === 0 && color[1] === 0 && color[2] === 0);
}

export function sameColor(first, second) {
  return first[0] === second[0] && first[1] === second[1] && first[2] === second[2];
}

export function hsvToRgb([hue, saturation, value]) {
  const sector = (hue / 256) * 6;
  const chroma = (value / 255) * (saturation / 255);
  const secondary = chroma * (1 - Math.abs((sector % 2) - 1));
  const floor = value / 255 - chroma;
  const order = [[chroma, secondary, 0], [secondary, chroma, 0], [0, chroma, secondary], [0, secondary, chroma], [secondary, 0, chroma], [chroma, 0, secondary]];
  return order[Math.floor(sector) % 6].map((channel) => Math.round((channel + floor) * 255));
}

export function rgbToHsv([red, green, blue]) {
  const high = Math.max(red, green, blue);
  const delta = high - Math.min(red, green, blue);
  if (delta === 0) return [0, 0, high];
  const sector = high === red ? ((green - blue) / delta + 6) % 6 : high === green ? (blue - red) / delta + 2 : (red - green) / delta + 4;
  return [Math.round((sector / 6) * 256) % 256, Math.round((delta / high) * 255), high];
}

export function hsvToHex(color) {
  return `#${hsvToRgb(color).map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

export function hexToHsv(hex) {
  const digits = hex.replace("#", "");
  const full = digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits;
  return rgbToHsv([0, 2, 4].map((start) => parseInt(full.slice(start, start + 2), 16)));
}

function ledmapBlock(source) {
  const start = source.search(/const\s+uint8_t\s+PROGMEM\s+ledmap\s*\[\s*\]\s*\[[^\]]*\]\s*\[\s*3\s*\]\s*=\s*\{/);
  if (start < 0) return null;
  const open = source.indexOf("{", start);
  return { start, open, close: closingBrace(source, open) };
}

function closingBrace(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth += 1;
    if (text[i] === "}") depth -= 1;
    if (depth === 0) return i;
  }
  throw new Error("ledmap[] is not closed");
}

function ledmapEntries(source, block) {
  const entries = [];
  const pattern = /\[\s*(\d+)\s*\]\s*=\s*\{/g;
  pattern.lastIndex = block.open + 1;
  let match;
  while ((match = pattern.exec(source)) !== null && match.index < block.close) {
    const open = match.index + match[0].length - 1;
    const close = closingBrace(source, open);
    entries.push({ layer: Number(match[1]), open, close });
    pattern.lastIndex = close;
  }
  return entries;
}

function parseTriples(text) {
  return [...text.matchAll(/\{\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\}/g)].map((match) => [Number(match[1]), Number(match[2]), Number(match[3])]);
}

export function hasLedmap(source) {
  return ledmapBlock(source) !== null;
}

export function parseLedmap(source) {
  const block = ledmapBlock(source);
  if (!block) return [];
  const layers = [];
  ledmapEntries(source, block).forEach((entry) => {
    const triples = parseTriples(source.slice(entry.open + 1, entry.close));
    layers[entry.layer] = Array.from({ length: LED_COUNT }, (_, led) => triples[led] ?? OFF);
  });
  return layers;
}

export function toKeyOrder(ledColors) {
  return keyToLed.map((led) => ledColors?.[led] ?? OFF);
}

export function toLedOrder(keyColors) {
  return ledToKey.map((key) => keyColors[key] ?? OFF);
}

export function layerKeyColors(source, layer) {
  return toKeyOrder(parseLedmap(source)[layer]);
}

export function allLayerKeyColors(source, layerCount) {
  const ledLayers = parseLedmap(source);
  return Array.from({ length: layerCount }, (_, layer) => toKeyOrder(ledLayers[layer]));
}

function formatEntry(ledColors) {
  return `{ ${ledColors.map((color) => `{${color.join(",")}}`).join(", ")} }`;
}

const colorSupportBefore = `extern rgb_config_t rgb_matrix_config;

RGB hsv_to_rgb_with_value(HSV hsv) {
  RGB rgb = hsv_to_rgb( hsv );
  float f = (float)rgb_matrix_config.hsv.v / UINT8_MAX;
  return (RGB){ f * rgb.r, f * rgb.g, f * rgb.b };
}

const uint8_t PROGMEM ledmap[][RGB_MATRIX_LED_COUNT][3] = {
`;

const colorSupportAfter = `
};

void set_layer_color(int layer) {
  for (int i = 0; i < RGB_MATRIX_LED_COUNT; i++) {
    HSV hsv = {
      .h = pgm_read_byte(&ledmap[layer][i][0]),
      .s = pgm_read_byte(&ledmap[layer][i][1]),
      .v = pgm_read_byte(&ledmap[layer][i][2]),
    };
    if (!hsv.h && !hsv.s && !hsv.v) {
        rgb_matrix_set_color( i, 0, 0, 0 );
    } else {
        RGB rgb = hsv_to_rgb_with_value(hsv);
        rgb_matrix_set_color(i, rgb.r, rgb.g, rgb.b);
    }
  }
}

bool rgb_matrix_indicators_user(void) {
  if (!keyboard_config.disable_layer_led) {
    switch (biton32(layer_state)) {
     default:
        if (rgb_matrix_get_flags() == LED_FLAG_NONE) {
          rgb_matrix_set_color_all(0, 0, 0);
        }
    }
  } else {
    if (rgb_matrix_get_flags() == LED_FLAG_NONE) {
      rgb_matrix_set_color_all(0, 0, 0);
    }
  }

  return true;
}
`;

export function hasCustomLighting(source) {
  return !hasLedmap(source) && /\b(rgb_matrix_indicators_user|set_layer_color|hsv_to_rgb_with_value)\b/.test(source);
}

function keymapsEnd(source) {
  const start = source.search(/const\s+uint16_t\s+PROGMEM\s+keymaps\s*\[/);
  if (start < 0) throw new Error("keymap.c has no keymaps[] array");
  return source.indexOf(";", closingBrace(source, source.indexOf("{", start))) + 1;
}

function withColorSupport(source) {
  if (hasLedmap(source)) return source;
  if (hasCustomLighting(source)) throw new Error("keymap.c has its own lighting code without a ledmap, so colors can't be edited here");
  const end = keymapsEnd(source);
  return `${source.slice(0, end)}\n\n${colorSupportBefore}${colorSupportAfter}${source.slice(end)}`;
}

function withEntry(source, layer, ledColors) {
  const block = ledmapBlock(source);
  const entries = ledmapEntries(source, block);
  const existing = entries.find((entry) => entry.layer === layer);
  if (existing) return source.slice(0, existing.open) + formatEntry(ledColors) + source.slice(existing.close + 1);
  const following = entries.find((entry) => entry.layer > layer);
  const text = `[${layer}] = ${formatEntry(ledColors)},\n\n    `;
  if (following) {
    const at = source.lastIndexOf("[", following.open);
    return source.slice(0, at) + text + source.slice(at);
  }
  const before = source.slice(0, block.close).replace(/\s*$/, "");
  const separator = entries.length ? "\n\n    " : "\n    ";
  return `${before}${entries.length && !before.endsWith(",") ? "," : ""}${separator}[${layer}] = ${formatEntry(ledColors)},\n\n${source.slice(block.close)}`;
}

const casePattern = /(\n[ \t]*)case (\d+):\s*\n[ \t]*set_layer_color\(\2\);\s*\n[ \t]*break;/g;

export function layerColorCases(source) {
  return [...source.matchAll(casePattern)].map((match) => Number(match[2]));
}

function caseText(indent, layer) {
  return `${indent}case ${layer}:${indent}  set_layer_color(${layer});${indent}  break;`;
}

function withLayerCase(source, layer) {
  const cases = [...source.matchAll(casePattern)];
  if (cases.some((match) => Number(match[2]) === layer)) return source;
  const previous = cases.filter((match) => Number(match[2]) < layer).at(-1);
  if (previous) {
    const at = previous.index + previous[0].length;
    return source.slice(0, at) + caseText(previous[1], layer) + source.slice(at);
  }
  if (cases.length) return source.slice(0, cases[0].index) + caseText(cases[0][1], layer) + source.slice(cases[0].index);
  const switchMatch = source.match(/switch\s*\(\s*biton32\s*\(\s*layer_state\s*\)\s*\)\s*\{/);
  if (!switchMatch) throw new Error("keymap.c has no layer switch in rgb_matrix_indicators_user");
  const at = switchMatch.index + switchMatch[0].length;
  return source.slice(0, at) + caseText("\n      ", layer) + source.slice(at);
}

export function withLayerKeyColors(source, layer, keyColors) {
  const current = layerKeyColors(source, layer);
  if (hasLedmap(source) && current.every((color, key) => sameColor(color, keyColors[key])) && layerColorCases(source).includes(layer)) return source;
  const prepared = withColorSupport(source);
  return withLayerCase(withEntry(prepared, layer, toLedOrder(keyColors)), layer);
}

export function withKeymapLayerColors(keymap, layer, keyColors) {
  const source = withLayerKeyColors(keymap.source, layer, keyColors);
  return source === keymap.source ? keymap : { ...keymap, source };
}

export function filledColors(colors, indices, color) {
  const chosen = new Set(indices);
  return colors.map((existing, index) => (chosen.has(index) ? [...color] : existing));
}

export function clearedColors(colors, indices) {
  return filledColors(colors, indices, OFF);
}

const navigationCodes = /^KC_(LEFT|RIGHT|UP|DOWN|HOME|END|PGUP|PGDN|PAGE_UP|PAGE_DOWN|INS|INSERT|DEL|DELETE|BSPC|BACKSPACE|TAB|ENT|ENTER|ESC|ESCAPE|SPC|SPACE|MS_\w+|WH_\w+|BTN\d)$/;
const modifierCodes = /^KC_(LEFT_|RIGHT_|L|R)(CTRL|CTL|SHIFT|SFT|ALT|GUI|CMD|WIN|OPT)$/;
const functionCodes = /^KC_(F\d{1,2}|PSCR|PRINT_SCREEN|SCRL|PAUS|CAPS|CAPS_LOCK|NUM|APP|MENU)$/;
const mediaCodes = /^(KC_(AUDIO|MEDIA|MPLY|MNXT|MPRV|VOL|MUTE|BRIU|BRID|BRIGHTNESS|MSTP|WWW)\w*|RGB_\w+|RM_\w+|QK_\w+|TOGGLE_LAYER_COLOR|LED_LEVEL)$/;

export const keyTypes = [
  { id: "letter", name: "Letters" },
  { id: "number", name: "Numbers" },
  { id: "modifier", name: "Modifiers" },
  { id: "layer", name: "Layer keys" },
  { id: "navigation", name: "Navigation & editing" },
  { id: "symbol", name: "Symbols" },
  { id: "function", name: "Function keys" },
  { id: "media", name: "Media & system" },
  { id: "off", name: "Transparent & blocked" },
];

export const defaultTypeColors = {
  letter: [150, 200, 255],
  number: [32, 230, 255],
  modifier: [190, 160, 255],
  layer: null,
  navigation: [100, 220, 230],
  symbol: [12, 210, 255],
  function: [43, 230, 255],
  media: [220, 200, 255],
  off: [0, 0, 0],
};

function basicType(code) {
  if (code === "KC_TRANSPARENT" || code === "KC_TRNS" || code === "KC_NO" || code === "XXXXXXX" || code === "_______") return "off";
  if (/^(KC_|DE_)[A-Z]$/.test(code) || /^DE_(UDIA|ODIA|ADIA|SS)$/.test(code)) return "letter";
  if (/^(KC_|DE_|KC_KP_|KC_P)\d$/.test(code)) return "number";
  if (modifierCodes.test(code)) return "modifier";
  if (navigationCodes.test(code)) return "navigation";
  if (functionCodes.test(code)) return "function";
  if (mediaCodes.test(code)) return "media";
  return "symbol";
}

export function keyType(keycode) {
  const node = parseKeycode(keycode);
  if (node.kind === "layer" || node.kind === "layertap") return "layer";
  if (node.kind === "osm") return "modifier";
  if (node.kind === "modtap") return node.tap.code ? basicType(node.tap.code) : "modifier";
  if (node.kind === "basic") return node.mods.length && !node.code ? "modifier" : basicType(node.code);
  return "media";
}

export function keyTargetLayer(keycode) {
  const node = parseKeycode(keycode);
  return node.kind === "layer" || node.kind === "layertap" ? node.layer : null;
}

export function colorsByType(keys, typeColors, layerColorOf) {
  return keys.map((keycode) => {
    const type = keyType(keycode);
    if (type === "layer" && !typeColors.layer) return [...layerColorOf(keyTargetLayer(keycode))];
    return [...(typeColors[type] ?? OFF)];
  });
}

export function keysLeadingTo(keys, target) {
  return keys.flatMap((keycode, index) => (keyTargetLayer(keycode) === target ? [index] : []));
}

function mixHue(from, to, amount) {
  const distance = ((to - from + 384) % 256) - 128;
  return Math.round(from + distance * amount + 256) % 256;
}

export function mixColors(from, to, amount) {
  const saturation = Math.round(from[1] + (to[1] - from[1]) * amount);
  const value = Math.round(from[2] + (to[2] - from[2]) * amount);
  return [mixHue(from[0], to[0], amount), saturation, value];
}

export function gradientColors(colors, indices, from, to, positions) {
  if (indices.length < 2) return filledColors(colors, indices, from);
  const xs = indices.map((index) => positions[index].x);
  const low = Math.min(...xs);
  const span = Math.max(...xs) - low || 1;
  const amounts = new Map(indices.map((index) => [index, (positions[index].x - low) / span]));
  return colors.map((existing, index) => (amounts.has(index) ? mixColors(from, to, amounts.get(index)) : existing));
}

export function usedColors(colorLayers) {
  const counts = new Map();
  colorLayers.flat().filter((color) => !isOff(color)).forEach((color) => {
    const key = color.join(",");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  });
  return [...counts].sort((first, second) => second[1] - first[1]).map(([key]) => key.split(",").map(Number));
}

export const curatedPalette = [
  [0, 255, 255], [14, 255, 255], [32, 255, 255], [43, 255, 255], [64, 255, 255], [85, 255, 255],
  [106, 255, 255], [128, 255, 255], [150, 255, 255], [170, 255, 255], [191, 255, 255], [213, 255, 255],
  [234, 255, 255], [0, 0, 255], [150, 120, 200], [20, 140, 255],
];

export function litCount(colors) {
  return colors.filter((color) => !isOff(color)).length;
}
