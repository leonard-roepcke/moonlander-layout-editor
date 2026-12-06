import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseKeymap, serializeKeymap, withKey, withNewLayer, withSwappedKeys } from "../js/keymap.js";

const sample = readFileSync(new URL("../demo/keymap.c", import.meta.url), "utf8");

test("roundtrip keeps file byte-identical", () => {
  assert.equal(serializeKeymap(parseKeymap(sample)), sample);
});

test("parses all layers with 72 keys", () => {
  const keymap = parseKeymap(sample);
  assert.ok(keymap.layers.length >= 1);
  keymap.layers.forEach((keys) => assert.equal(keys.length, 72));
});

test("edit changes exactly one key", () => {
  const keymap = parseKeymap(sample);
  const edited = parseKeymap(serializeKeymap(withKey(keymap, 0, 15, "KC_Z")));
  assert.equal(edited.layers[0][15], "KC_Z");
  edited.layers[0].forEach((key, index) => index !== 15 && assert.equal(key, keymap.layers[0][index]));
});

test("swap and new layer survive serialization", () => {
  const keymap = withNewLayer(withSwappedKeys(parseKeymap(sample), 0, 15, 16));
  const reparsed = parseKeymap(serializeKeymap(keymap));
  assert.equal(reparsed.layers.length, keymap.layers.length);
  assert.equal(reparsed.layers[0][15], keymap.layers[0][15]);
  assert.equal(reparsed.layers.at(-1)[0], "KC_TRANSPARENT");
});

test("deleting a middle layer renumbers layer keys, LED map and color cases", async () => {
  const { withoutLayer } = await import("../js/keymap.js");
  const { existsSync } = await import("node:fs");
  const path = "/home/core/moonlander/zsa_moonlander_leos-rain-variant_source/keymap.c";
  if (!existsSync(path)) return;
  const original = parseKeymap(readFileSync(path, "utf8"));
  const edited = withoutLayer(original, 2);
  const reparsed = parseKeymap(serializeKeymap(edited));
  assert.equal(reparsed.layers.length, 4);
  assert.equal(reparsed.layers[0][71], "KC_ESCAPE");
  assert.equal(reparsed.layers[0][66], "LT(2, KC_TAB)");
  assert.equal(reparsed.layers[0][60], "TG(3)");
  assert.equal(reparsed.layers[0][70], "LT(1, KC_ENTER)");
  assert.deepEqual(reparsed.layers[2], original.layers[3]);
  const text = serializeKeymap(edited);
  assert.equal((text.match(/\n\s*\[\d\] = \{ \{/g) ?? []).length, 4);
  assert.match(text, /\[3\] = \{ \{127,255,255\}/);
  assert.doesNotMatch(text, /set_layer_color\(4\)/);
  assert.match(text, /case 3:\s*\n\s*set_layer_color\(3\);/);
});
