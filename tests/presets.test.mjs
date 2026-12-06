import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseKeymap, serializeKeymap } from "../js/keymap.js";
import { isValidKeycodeText } from "../js/keycode.js";
import { freshLayout, layerPresets, presetKeys, qwertzKeys, withGermanInclude, withPresetLayer } from "../js/presets.js";

const sample = readFileSync(new URL("../demo/keymap.c", import.meta.url), "utf8");

test("every preset has 72 valid keycodes", () => {
  const current = parseKeymap(sample).layers[0];
  for (const preset of layerPresets) {
    const keys = presetKeys(preset.id, current);
    assert.equal(keys.length, 72, preset.id);
    keys.forEach((code) => assert.ok(isValidKeycodeText(code), `${preset.id}: ${code}`));
  }
});

test("transparent, blocked and copy presets", () => {
  const current = parseKeymap(sample).layers[1];
  assert.ok(presetKeys("transparent").every((code) => code === "KC_TRANSPARENT"));
  assert.ok(presetKeys("blocked").every((code) => code === "KC_NO"));
  assert.deepEqual(presetKeys("copy", current), current);
  assert.notEqual(presetKeys("copy", current), current);
});

test("QWERTZ swaps Y and Z and has umlauts and sharp s", () => {
  assert.equal(qwertzKeys.length, 72);
  assert.equal(qwertzKeys[21], "DE_Z");
  assert.equal(qwertzKeys[44], "DE_Y");
  for (const code of ["DE_SS", "DE_UDIA", "DE_ODIA", "DE_ADIA", "KC_SPACE", "KC_ENTER", "KC_BSPC"]) assert.ok(qwertzKeys.includes(code), code);
  assert.equal(new Set(qwertzKeys.filter((code) => /^(KC_[A-Z]|DE_[YZ])$/.test(code))).size, 26);
});

test("German include is added once, right after QMK_KEYBOARD_H", () => {
  const source = withGermanInclude(sample);
  assert.match(source, /#include QMK_KEYBOARD_H\n#include "keymap_german.h"\n/);
  assert.equal(withGermanInclude(source), source);
});

test("adding a QWERTZ layer adds the include, a transparent one does not", () => {
  const keymap = parseKeymap(sample);
  const german = withPresetLayer(keymap, presetKeys("qwertz"));
  assert.equal(german.layers.length, keymap.layers.length + 1);
  assert.match(german.source, /keymap_german\.h/);
  const reparsed = parseKeymap(serializeKeymap(german));
  assert.deepEqual(reparsed.layers.at(-1), qwertzKeys);
  assert.doesNotMatch(withPresetLayer(keymap, presetKeys("transparent")).source, /keymap_german\.h/);
});

test("a fresh layout has one QWERTZ layer and keeps the template's other code", () => {
  const fresh = parseKeymap(serializeKeymap(freshLayout(parseKeymap(sample))));
  assert.equal(fresh.layers.length, 1);
  assert.deepEqual(fresh.layers[0], qwertzKeys);
  assert.match(fresh.source, /process_record_user/);
});

test("QWERTZ letters sit one column inward and spare thumb keys stay empty", () => {
  assert.deepEqual(qwertzKeys.slice(16, 21), ["KC_Q", "KC_W", "KC_E", "KC_R", "KC_T"]);
  assert.deepEqual(qwertzKeys.slice(21, 28), ["DE_Z", "KC_U", "KC_I", "KC_O", "KC_P", "DE_UDIA", "DE_PLUS"]);
  assert.deepEqual([qwertzKeys[59], qwertzKeys[60]], ["KC_SPACE", "KC_SPACE"]);
  assert.deepEqual([qwertzKeys[13], qwertzKeys[53]], ["KC_BSPC", "KC_ENTER"]);
  assert.deepEqual(qwertzKeys.slice(66), Array(6).fill("KC_TRANSPARENT"));
});
