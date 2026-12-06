const keyCount = 72;
const germanInclude = '#include "keymap_german.h"';

export const qwertzKeys = [
  "DE_CIRC", "KC_1", "KC_2", "KC_3", "KC_4", "KC_5", "KC_PAGE_UP", "KC_PAGE_DOWN", "KC_6", "KC_7", "KC_8", "KC_9", "KC_0", "DE_SS",
  "KC_TAB", "KC_Q", "KC_W", "KC_E", "KC_R", "KC_T", "DE_ACUT", "DE_PLUS", "DE_Z", "KC_U", "KC_I", "KC_O", "KC_P", "DE_UDIA",
  "KC_ESCAPE", "KC_A", "KC_S", "KC_D", "KC_F", "KC_G", "KC_HOME", "KC_END", "KC_H", "KC_J", "KC_K", "KC_L", "DE_ODIA", "DE_ADIA",
  "KC_LEFT_SHIFT", "DE_Y", "KC_X", "KC_C", "KC_V", "KC_B", "KC_N", "KC_M", "DE_COMM", "DE_DOT", "DE_MINS", "KC_RIGHT_SHIFT",
  "KC_LEFT_CTRL", "KC_LEFT_GUI", "KC_LEFT_ALT", "DE_LABK", "DE_HASH", "KC_APPLICATION", "KC_CAPS_LOCK", "KC_LEFT", "KC_DOWN", "KC_UP", "KC_RIGHT", "KC_RIGHT_ALT",
  "KC_SPACE", "KC_BSPC", "KC_DELETE", "KC_INSERT", "KC_RIGHT_CTRL", "KC_ENTER",
];

export const layerPresets = [
  { id: "transparent", title: "Transparent", hint: "Every key falls through to the layer below" },
  { id: "blocked", title: "Blocked", hint: "Every key does nothing (KC_NO)" },
  { id: "qwertz", title: "QWERTZ", hint: "Standard German layout with umlauts" },
  { id: "copy", title: "Copy of current layer", hint: "Start from the layer you are on" },
];

export function presetKeys(id, currentKeys = []) {
  if (id === "blocked") return Array(keyCount).fill("KC_NO");
  if (id === "qwertz") return [...qwertzKeys];
  if (id === "copy" && currentKeys.length === keyCount) return [...currentKeys];
  return Array(keyCount).fill("KC_TRANSPARENT");
}

export function usesGermanKeycodes(keys) {
  return keys.some((code) => /\bDE_[A-Z0-9_]+/.test(code));
}

export function withGermanInclude(source) {
  if (source.includes("keymap_german.h")) return source;
  const boardInclude = source.match(/#include\s+QMK_KEYBOARD_H[^\n]*\n/);
  if (!boardInclude) return `${germanInclude}\n${source}`;
  const end = boardInclude.index + boardInclude[0].length;
  return `${source.slice(0, end)}${germanInclude}\n${source.slice(end)}`;
}

function withIncludesFor(keymap, keys) {
  return usesGermanKeycodes(keys) ? { ...keymap, source: withGermanInclude(keymap.source) } : keymap;
}

export function withNeededIncludes(keymap) {
  if (keymap.source.includes("keymap_german.h")) return keymap;
  return withIncludesFor(keymap, keymap.layers.flat());
}

export function withPresetLayer(keymap, keys) {
  return withIncludesFor({ ...keymap, layers: [...keymap.layers, keys] }, keys);
}

export function freshLayout(template) {
  return withIncludesFor({ ...template, layers: [[...qwertzKeys]] }, qwertzKeys);
}
