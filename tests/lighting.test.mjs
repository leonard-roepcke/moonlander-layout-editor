import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { parseKeymap, serializeKeymap } from "../js/keymap.js";
import { hasLedmap } from "../js/colors.js";
import { defaultLighting, lightingSettings, parseKeymapLighting, parseLightingConfig, rippleStrength, withKeymapLighting, withLightingConfig, withoutKeymapLighting } from "../js/lighting.js";

const demo = readFileSync(new URL("../demo/keymap.c", import.meta.url), "utf8");
const personalFolder = "/home/core/moonlander/zsa_moonlander_leos-rain-variant_source";
const oryxConfig = `#define FLOW_TAP_TERM 100

#undef RGB_MATRIX_TIMEOUT
#define RGB_MATRIX_TIMEOUT 900000

#define RGB_MATRIX_STARTUP_SPD 60

#undef ENABLE_RGB_MATRIX_BREATHING
#undef ENABLE_RGB_MATRIX_DIGITAL_RAIN
#undef ENABLE_RGB_MATRIX_SPLASH
`;

function settings(overrides = {}) {
  return { ...defaultLighting, ...overrides, ripple: { ...defaultLighting.ripple, ...overrides.ripple } };
}

test("parses Oryx config values", () => {
  const parsed = parseLightingConfig(oryxConfig);
  assert.equal(parsed.effect, "SOLID_COLOR");
  assert.equal(parsed.speed, 60, "falls back to the startup speed");
  assert.equal(parsed.timeout, 15);
  assert.deepEqual(parsed.enabled, []);
});

test("writes lighting into config.h and leaves the rest untouched", () => {
  const written = withLightingConfig(oryxConfig, settings({ effect: "DIGITAL_RAIN", enabled: ["SPLASH"], speed: 90, brightness: 120, timeout: 5 }));
  assert.doesNotMatch(written, /#undef ENABLE_RGB_MATRIX_DIGITAL_RAIN/);
  assert.doesNotMatch(written, /#undef ENABLE_RGB_MATRIX_SPLASH/);
  assert.match(written, /#undef ENABLE_RGB_MATRIX_BREATHING\n/);
  assert.match(written, /^#undef RGB_MATRIX_TIMEOUT\n#define RGB_MATRIX_TIMEOUT 300000$/m, "existing define edited in place");
  assert.match(written, /#define RGB_MATRIX_DEFAULT_MODE RGB_MATRIX_DIGITAL_RAIN/);
  assert.match(written, /#define RGB_MATRIX_KEYPRESSES/);
  assert.match(written, /#define RGB_MATRIX_FRAMEBUFFER_EFFECTS/);
  assert.ok(written.startsWith("#define FLOW_TAP_TERM 100\n\n#undef RGB_MATRIX_TIMEOUT\n"));
  const parsed = parseLightingConfig(written);
  assert.equal(parsed.effect, "DIGITAL_RAIN");
  assert.deepEqual(parsed.enabled, ["SPLASH"]);
  assert.equal(parsed.speed, 90);
  assert.equal(parsed.brightness, 120);
  assert.equal(parsed.timeout, 5);
});

test("rewriting replaces the managed block instead of adding another", () => {
  const once = withLightingConfig(oryxConfig, settings({ effect: "BREATHING" }));
  const twice = withLightingConfig(once, settings({ effect: "SOLID_COLOR" }));
  assert.equal(twice.match(/layout-editor: lighting begin/g).length, 1);
  assert.doesNotMatch(twice, /RGB_MATRIX_KEYPRESSES/);
  assert.equal(parseLightingConfig(twice).effect, "SOLID_COLOR");
  assert.equal(withLightingConfig(twice, settings({ effect: "SOLID_COLOR" })), twice);
});

test("empty config.h gets a complete block", () => {
  const written = withLightingConfig("", settings({ ripple: { enabled: true } }));
  assert.match(written, /^\/\* layout-editor: lighting begin \*\//);
  assert.match(written, /#define RGB_MATRIX_KEYPRESSES/);
});

test("ripple block is added between markers and removed byte-identical", () => {
  const withRipple = withKeymapLighting(demo, settings({ ripple: { enabled: true, color: "custom", hue: 40, saturation: 200, skipUnlit: true } }));
  assert.ok(hasLedmap(withRipple));
  assert.match(withRipple, /\/\* layout-editor: lighting begin \*\/[\s\S]*layout_editor_ripple[\s\S]*\/\* layout-editor: lighting end \*\//);
  assert.match(withRipple, /layout_editor_lighting\(\); \/\* layout-editor: lighting \*\/\n  return true;/);
  assert.match(withRipple, /if \(unlit\) continue;/);
  assert.equal(serializeKeymap(parseKeymap(withRipple)), withRipple);
  const parsed = parseKeymapLighting(withRipple).ripple;
  assert.deepEqual(parsed, { enabled: true, color: "custom", hue: 40, saturation: 200, speed: 6, width: 20, skipUnlit: true });
  const off = withKeymapLighting(withRipple, settings());
  assert.equal(off, withoutKeymapLighting(withRipple));
  assert.doesNotMatch(off, /layout-editor/);
});

test("lighting settings merge config.h and keymap.c", () => {
  const source = withKeymapLighting(demo, settings({ layerColors: false, applyOnBoot: true }));
  const merged = lightingSettings(withLightingConfig("", settings({ effect: "BREATHING" })), source);
  assert.equal(merged.effect, "BREATHING");
  assert.equal(merged.layerColors, false);
  assert.equal(merged.applyOnBoot, true);
  assert.match(source, /rgb_matrix_mode_noeeprom\(RGB_MATRIX_DEFAULT_MODE\)/);
});

test("ripple strength peaks at the ring and fades", () => {
  const ripple = { speed: 6, width: 20 };
  const hit = { x: 0, y: 0, time: 0 };
  assert.equal(rippleStrength({ x: 0, y: 0 }, [hit], 0, ripple), 255);
  const radius = Math.floor((500 * 6) / 32);
  assert.ok(rippleStrength({ x: radius, y: 0 }, [hit], 500, ripple) > 100);
  assert.equal(rippleStrength({ x: 0, y: 0 }, [hit], 500, ripple), 0);
  assert.equal(rippleStrength({ x: 10, y: 0 }, [hit], 5000, ripple), 0);
});

test("personal layout round-trips through the lighting block", { skip: !existsSync(`${personalFolder}/keymap.c`) }, () => {
  const text = readFileSync(`${personalFolder}/keymap.c`, "utf8");
  const config = readFileSync(`${personalFolder}/config.h`, "utf8");
  assert.equal(serializeKeymap(parseKeymap(text)), text);
  const lit = withKeymapLighting(text, settings({ ripple: { enabled: true } }));
  assert.notEqual(lit, text);
  assert.equal(withKeymapLighting(lit, settings()), text);
  const parsed = parseLightingConfig(config);
  assert.equal(parsed.timeout, 15);
  const rewritten = withLightingConfig(config, { ...settings(), ...parsed });
  assert.ok(rewritten.startsWith(config.trimEnd()), "only a block is appended when nothing else changes");
});
