export const KEY_COUNT = 72;
export const MAX_LAYERS = 8;

const rowLengths = [14, 14, 14, 12, 12, 6];
const cellWidth = 16;

function findKeymapsBlock(source) {
  const start = source.search(/const\s+uint16_t\s+PROGMEM\s+keymaps\s*\[\s*\]\s*\[\s*MATRIX_ROWS\s*\]\s*\[\s*MATRIX_COLS\s*\]\s*=\s*\{/);
  if (start < 0) throw new Error("keymap.c has no keymaps[] array");
  const open = source.indexOf("{", start);
  const close = matchingBrace(source, open);
  return { start, open, close, end: source.indexOf(";", close) + 1 };
}

function skipComment(text, position) {
  if (text.startsWith("//", position)) return text.indexOf("\n", position) < 0 ? text.length : text.indexOf("\n", position);
  if (text.startsWith("/*", position)) return text.indexOf("*/", position) < 0 ? text.length : text.indexOf("*/", position) + 1;
  return position;
}

function matchingClose(text, open, opener, closer) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    i = skipComment(text, i);
    if (text[i] === opener) depth += 1;
    if (text[i] === closer) depth -= 1;
    if (depth === 0) return i;
  }
  return -1;
}

function matchingBrace(source, open) {
  const close = matchingClose(source, open, "{", "}");
  if (close < 0) throw new Error("keymaps[] array is not closed");
  return close;
}

function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function parseLayers(body) {
  const layers = [];
  const pattern = /\[\s*(\d+)\s*\]\s*=\s*LAYOUT(?:_moonlander)?\s*\(/g;
  let match;
  while ((match = pattern.exec(body)) !== null) {
    const argsStart = pattern.lastIndex;
    const argsEnd = matchingParen(body, argsStart - 1);
    const keys = splitTopLevel(stripComments(body.slice(argsStart, argsEnd)));
    if (keys.length !== KEY_COUNT) throw new Error(`Layer ${match[1]} has ${keys.length} keys, expected ${KEY_COUNT}`);
    layers[Number(match[1])] = keys;
    pattern.lastIndex = argsEnd;
  }
  if (layers.length === 0) throw new Error("No LAYOUT_moonlander(...) layers found");
  return Array.from(layers, (keys) => keys ?? Array(KEY_COUNT).fill("KC_NO"));
}

function matchingParen(text, open) {
  const close = matchingClose(text, open, "(", ")");
  if (close < 0) throw new Error("LAYOUT_moonlander( is not closed");
  return close;
}

function parseCustomKeycodes(source) {
  const match = source.match(/enum\s+custom_keycodes\s*\{([\s\S]*?)\}/);
  if (!match) return [];
  return splitTopLevel(stripComments(match[1])).map((entry) => entry.split("=")[0].trim()).filter(Boolean);
}

export function parseKeymap(source) {
  const block = findKeymapsBlock(source);
  const layers = parseLayers(source.slice(block.open + 1, block.close));
  return { source, layers, customKeycodes: parseCustomKeycodes(source) };
}

function formatRow(keys, splitAt, gap) {
  const cells = keys.map((key) => `${key},`.padEnd(cellWidth));
  return `    ${cells.slice(0, splitAt).join("")}${" ".repeat(gap)}${cells.slice(splitAt).join("")}`;
}

function formatLayer(keys, index) {
  const rows = [];
  let offset = 0;
  rowLengths.forEach((length, row) => {
    const slice = keys.slice(offset, offset + length);
    offset += length;
    rows.push(formatRow(slice, length / 2, [32, 32, 64, 32, 96, 16][row]));
  });
  const lastRow = rows.length - 1;
  rows[lastRow] = rows[lastRow].replace(/,\s*$/, "");
  return `  [${index}] = LAYOUT_moonlander(\n${rows.join("\n")}\n  ),`;
}

export function serializeKeymap(keymap) {
  const block = findKeymapsBlock(keymap.source);
  const header = keymap.source.slice(block.start, block.open + 1);
  const layers = keymap.layers.map((keys, index) => formatLayer(keys, index)).join("\n");
  const replacement = `${header}\n${layers}\n};`;
  return keymap.source.slice(0, block.start) + replacement + keymap.source.slice(block.end);
}

export function withKey(keymap, layer, index, keycode) {
  const layers = keymap.layers.map((keys, layerIndex) => (layerIndex === layer ? keys.map((key, keyIndex) => (keyIndex === index ? keycode : key)) : keys));
  return { ...keymap, layers };
}

export function withSwappedKeys(keymap, layer, first, second) {
  const keys = keymap.layers[layer];
  return withKey(withKey(keymap, layer, first, keys[second]), layer, second, keys[first]);
}

export function withNewLayer(keymap) {
  if (keymap.layers.length >= MAX_LAYERS) return keymap;
  return { ...keymap, layers: [...keymap.layers, Array(KEY_COUNT).fill("KC_TRANSPARENT")] };
}

export function withoutLastLayer(keymap) {
  if (keymap.layers.length <= 1) return keymap;
  return { ...keymap, layers: keymap.layers.slice(0, -1) };
}

const layerFunctionPattern = /^(MO|TG|TO|TT|OSL|DF)\(\s*(\d+)\s*\)$/;
const layerTapPattern = /^LT\(\s*(\d+)\s*,\s*([\s\S]+)\)$/;

function renumberedKeycode(keycode, removed) {
  const layerTap = keycode.match(layerTapPattern);
  if (layerTap) {
    const layer = Number(layerTap[1]);
    if (layer === removed) return layerTap[2].trim();
    return layer > removed ? `LT(${layer - 1}, ${layerTap[2].trim()})` : keycode;
  }
  const layerFunction = keycode.match(layerFunctionPattern);
  if (!layerFunction) return keycode;
  const layer = Number(layerFunction[2]);
  if (layer === removed) return "KC_NO";
  return layer > removed ? `${layerFunction[1]}(${layer - 1})` : keycode;
}

function ledmapBlock(source) {
  const start = source.search(/ledmap\s*\[\s*\]\s*\[[^\]]*\]\s*\[\s*3\s*\]\s*=\s*\{/);
  if (start < 0) return null;
  const open = source.indexOf("{", start);
  return { open, close: matchingBrace(source, open) };
}

function entryRanges(body) {
  const ranges = [];
  const pattern = /\[\s*(\d+)\s*\]\s*=\s*\{/g;
  let match;
  while ((match = pattern.exec(body)) !== null) {
    const close = matchingClose(body, match.index + match[0].length - 1, "{", "}");
    const end = body.slice(close + 1).match(/^\s*,?\s*/)[0].length + close + 1;
    ranges.push({ layer: Number(match[1]), start: match.index, end, text: body.slice(match.index, end) });
    pattern.lastIndex = close;
  }
  return ranges;
}

function renumberLedmap(source, removed) {
  const block = ledmapBlock(source);
  if (!block) return source;
  const body = source.slice(block.open + 1, block.close);
  const kept = entryRanges(body)
    .filter((entry) => entry.layer !== removed)
    .map((entry) => (entry.layer > removed ? entry.text.replace(/^\[\s*\d+\s*\]/, `[${entry.layer - 1}]`) : entry.text));
  const leading = body.match(/^\s*/)[0];
  const trailing = body.match(/\s*$/)[0];
  return source.slice(0, block.open + 1) + leading + kept.join("").trimEnd() + trailing + source.slice(block.close);
}

function renumberLayerColorCases(source, removed) {
  const casePattern = /(\n[ \t]*)case (\d+):\s*\n[ \t]*set_layer_color\(\2\);\s*\n[ \t]*break;/g;
  return source.replace(casePattern, (whole, indent, number) => {
    const layer = Number(number);
    if (layer === removed) return "";
    if (layer < removed) return whole;
    return whole.replace(`case ${layer}:`, `case ${layer - 1}:`).replace(`set_layer_color(${layer})`, `set_layer_color(${layer - 1})`);
  });
}

export function withoutLayer(keymap, removed) {
  if (keymap.layers.length <= 1 || removed < 0 || removed >= keymap.layers.length) return keymap;
  const layers = keymap.layers.filter((_, layer) => layer !== removed).map((keys) => keys.map((keycode) => renumberedKeycode(keycode, removed)));
  const source = renumberLayerColorCases(renumberLedmap(keymap.source, removed), removed);
  return { ...keymap, source, layers };
}
