import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { parseKeymap, serializeKeymap, withoutLayer } from "../js/keymap.js";
import {
  OFF, allLayerKeyColors, clearedColors, colorsByType, defaultTypeColors, filledColors, gradientColors, hexToHsv, hsvToHex, keyToLed, keyType, keysLeadingTo,
  layerColorCases, layerKeyColors, ledPoints, ledToKey, litCount, parseLedmap, toKeyOrder, toLedOrder, usedColors, withKeymapLayerColors, withLayerKeyColors,
} from "../js/colors.js";

const demo = readFileSync(new URL("../demo/keymap.c", import.meta.url), "utf8");
const personalPath = "/home/core/moonlander/zsa_moonlander_leos-rain-variant_source/keymap.c";
const green = [85, 255, 255];
const red = [0, 255, 255];

function sampleWithLedmap() {
  return withLayerKeyColors(withLayerKeyColors(demo, 0, filledColors(Array(72).fill(OFF), [32], red)), 1, Array(72).fill(green));
}

test("key to LED mapping is a permutation that matches the Moonlander matrix", () => {
  assert.equal(new Set(keyToLed).size, 72);
  keyToLed.forEach((led, key) => assert.equal(ledToKey[led], key));
  assert.equal(keyToLed[32], 22, "F key (row 2, column 4) is LED 22");
  assert.equal(keyToLed[59], 35, "left red thumb");
  assert.equal(keyToLed[60], 71, "right red thumb");
  assert.deepEqual([66, 67, 68, 69, 70, 71].map((key) => keyToLed[key]), [32, 33, 34, 70, 69, 68]);
});

test("LED points follow g_led_config", () => {
  assert.deepEqual(ledPoints[0], { x: 0, y: 4 });
  assert.deepEqual(ledPoints[28], { x: 80, y: 51 });
  assert.deepEqual(ledPoints[35], { x: 108, y: 69 });
  assert.deepEqual(ledPoints[36], { x: 240, y: 4 });
  assert.deepEqual(ledPoints[71], { x: 132, y: 69 });
});

test("key and LED order convert back and forth", () => {
  const colors = Array.from({ length: 72 }, (_, i) => [i, 1, 2]);
  assert.deepEqual(toKeyOrder(toLedOrder(colors)), colors);
});

test("painting a keymap without ledmap adds Oryx-style color support", () => {
  const painted = withLayerKeyColors(demo, 1, Array(72).fill(green));
  assert.match(painted, /const uint8_t PROGMEM ledmap\[\]\[RGB_MATRIX_LED_COUNT\]\[3\] = \{\n    \[1\] = \{ \{85,255,255\}/);
  assert.deepEqual(layerColorCases(painted), [1]);
  assert.deepEqual(layerKeyColors(painted, 1), Array(72).fill(green));
  assert.deepEqual(layerKeyColors(painted, 0), Array(72).fill(OFF), "missing entries are no color");
  assert.equal(serializeKeymap(parseKeymap(painted)), painted);
});

test("repainting changes only that layer's entry and keeps cases ordered", () => {
  const source = sampleWithLedmap();
  assert.deepEqual(layerColorCases(source), [0, 1]);
  assert.deepEqual(layerKeyColors(source, 0)[32], red);
  const repainted = withLayerKeyColors(source, 0, filledColors(layerKeyColors(source, 0), [15], green));
  assert.deepEqual(layerKeyColors(repainted, 1), Array(72).fill(green));
  assert.deepEqual(layerKeyColors(repainted, 0)[15], green);
  assert.equal(withLayerKeyColors(repainted, 0, layerKeyColors(repainted, 0)), repainted, "same colors keep the text");
  const third = withLayerKeyColors(source, 2, Array(72).fill(red));
  assert.deepEqual(layerColorCases(third), [0, 1, 2]);
  assert.equal(parseLedmap(third).length, 3);
});

test("deleting a layer keeps ledmap entries and cases consistent", () => {
  const keymap = parseKeymap(withLayerKeyColors(sampleWithLedmap(), 2, Array(72).fill(red)));
  const removed = withoutLayer(keymap, 1);
  assert.deepEqual(layerKeyColors(removed.source, 1), Array(72).fill(red));
  assert.deepEqual(layerColorCases(removed.source), [0, 1]);
});

test("withKeymapLayerColors keeps the keymap object when nothing changes", () => {
  const keymap = parseKeymap(sampleWithLedmap());
  assert.equal(withKeymapLayerColors(keymap, 1, Array(72).fill(green)), keymap);
  assert.notEqual(withKeymapLayerColors(keymap, 1, Array(72).fill(red)), keymap);
});

test("hex and QMK HSV convert", () => {
  assert.equal(hsvToHex([0, 255, 255]), "#ff0000");
  assert.equal(hsvToHex([85, 255, 255]), "#02ff00");
  assert.equal(hsvToHex([0, 0, 255]), "#ffffff");
  assert.deepEqual(hexToHsv("#ff0000"), [0, 255, 255]);
  assert.deepEqual(hexToHsv("#000"), [0, 0, 0]);
  const roundTrip = hexToHsv(hsvToHex([150, 200, 255]));
  assert.ok(Math.abs(roundTrip[0] - 150) <= 1 && Math.abs(roundTrip[1] - 200) <= 1);
});

test("key types sort keycodes into groups", () => {
  assert.equal(keyType("KC_A"), "letter");
  assert.equal(keyType("DE_Z"), "letter");
  assert.equal(keyType("KC_7"), "number");
  assert.equal(keyType("KC_LEFT_SHIFT"), "modifier");
  assert.equal(keyType("OSM(MOD_LSFT)"), "modifier");
  assert.equal(keyType("MT(MOD_LGUI, KC_BSPC)"), "navigation");
  assert.equal(keyType("LT(1, KC_ENTER)"), "layer");
  assert.equal(keyType("MO(2)"), "layer");
  assert.equal(keyType("KC_LEFT"), "navigation");
  assert.equal(keyType("KC_F5"), "function");
  assert.equal(keyType("KC_TRANSPARENT"), "off");
  assert.equal(keyType("KC_NO"), "off");
  assert.equal(keyType("KC_MINUS"), "symbol");
});

test("colors by type use the target layer color for layer keys", () => {
  const keys = ["KC_A", "MO(2)", "KC_TRANSPARENT"];
  const colors = colorsByType(keys, defaultTypeColors, (layer) => [layer * 10, 255, 255]);
  assert.deepEqual(colors, [defaultTypeColors.letter, [20, 255, 255], OFF]);
  const fixed = colorsByType(keys, { ...defaultTypeColors, layer: red }, () => green);
  assert.deepEqual(fixed[1], red);
});

test("fill, clear, leading keys, used colors", () => {
  const colors = filledColors(Array(72).fill(OFF), [1, 2], red);
  assert.equal(litCount(colors), 2);
  assert.equal(litCount(clearedColors(colors, [1])), 1);
  assert.deepEqual(keysLeadingTo(["MO(1)", "KC_A", "LT(1, KC_B)", "TG(2)"], 1), [0, 2]);
  assert.deepEqual(usedColors([[red, red, green], [OFF, green, green]]), [green, red]);
});

test("gradient spreads from left to right across the selection", () => {
  const positions = Array.from({ length: 72 }, (_, i) => ({ x: i, y: 0 }));
  const colors = gradientColors(Array(72).fill(OFF), [0, 5, 10], [0, 255, 255], [100, 255, 255], positions);
  assert.deepEqual(colors[0], [0, 255, 255]);
  assert.deepEqual(colors[5], [50, 255, 255]);
  assert.deepEqual(colors[10], [100, 255, 255]);
  assert.deepEqual(colors[1], OFF);
  const wrapped = gradientColors(Array(72).fill(OFF), [0, 10], [250, 255, 255], [10, 255, 255], positions);
  assert.deepEqual(wrapped[10], [10, 255, 255], "hue takes the short way round");
});

test("all layer colors pad missing layers", () => {
  const all = allLayerKeyColors(sampleWithLedmap(), 3);
  assert.equal(all.length, 3);
  assert.deepEqual(all[2], Array(72).fill(OFF));
});

test("personal keymap ledmap round-trips byte-identical", { skip: !existsSync(personalPath) }, () => {
  const text = readFileSync(personalPath, "utf8");
  const ledLayers = parseLedmap(text);
  assert.equal(ledLayers.length, 5);
  ledLayers.forEach((layer) => assert.equal(layer.length, 72));
  assert.deepEqual(layerKeyColors(text, 0)[32], [0, 255, 255], "F glows red on the base layer");
  for (let layer = 0; layer < 5; layer++) assert.equal(withLayerKeyColors(text, layer, layerKeyColors(text, layer)), text);
  const repainted = withLayerKeyColors(text, 2, filledColors(layerKeyColors(text, 2), [0], green));
  const restored = withLayerKeyColors(repainted, 2, layerKeyColors(text, 2));
  const originalLine = text.split("\n").find((line) => line.trim().startsWith("[2] ="));
  const restoredLine = restored.split("\n").find((line) => line.trim().startsWith("[2] ="));
  assert.deepEqual(parseLedmap(restored), ledLayers);
  assert.equal(restoredLine.replace(/\s/g, ""), originalLine.replace(/\s/g, ""));
});
