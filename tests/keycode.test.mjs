import { test } from "node:test";
import assert from "node:assert/strict";
import { formatKeycode, isValidKeycodeText, parseKeycode } from "../js/keycode.js";
import { parseKeymap } from "../js/keymap.js";

test("keycodes round-trip through parse and format", () => {
  for (const code of ["KC_A", "LT(1, KC_TAB)", "MT(MOD_LGUI, KC_BSPC)", "MT(MOD_LCTL | MOD_LSFT, KC_B)", "LCTL(LSFT(KC_A))", "TG(4)", "OSM(MOD_LSFT)"]) {
    assert.equal(formatKeycode(parseKeycode(code)), code);
  }
});

test("shorthand mod-taps become MT", () => {
  assert.equal(formatKeycode(parseKeycode("LCTL_T(KC_A)")), "MT(MOD_LCTL, KC_A)");
});

test("unknown expressions stay raw", () => {
  assert.equal(parseKeycode("TD(DANCE_0)").kind, "raw");
});

test("raw input validation rejects text that would break the array", () => {
  for (const bad of ["KC_A, KC_B", "KC_A // x", "KC_A)", "(KC_A", "KC_A;", "{", ""]) assert.equal(isValidKeycodeText(bad), false, bad);
  for (const good of ["KC_A", "LT(1, KC_A)", "MT(MOD_LCTL | MOD_LSFT, KC_B)", "TD(DANCE_0)"]) assert.equal(isValidKeycodeText(good), true, good);
});

test("comments with brackets inside the keymap do not break parsing", () => {
  const keys = Array(72).fill("KC_NO").join(", ");
  const source = `const uint16_t PROGMEM keymaps[][MATRIX_ROWS][MATRIX_COLS] = {\n  // base :) {\n  [0] = LAYOUT_moonlander(${keys} /* ) */),\n};\n`;
  assert.equal(parseKeymap(source).layers[0].length, 72);
});
