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
