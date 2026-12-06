import { hasCustomLighting, hasLedmap, withLayerKeyColors } from "./colors.js";

export const effects = [
  { id: "SOLID_COLOR", name: "Solid color", group: "Static", builtIn: true },
  { id: "BREATHING", name: "Breathing", group: "Animated" },
  { id: "CYCLE_ALL", name: "Color cycle", group: "Animated" },
  { id: "CYCLE_LEFT_RIGHT", name: "Rainbow sweep", group: "Animated" },
  { id: "RAINBOW_MOVING_CHEVRON", name: "Rainbow chevron", group: "Animated" },
  { id: "CYCLE_OUT_IN", name: "Rainbow tunnel", group: "Animated" },
  { id: "HUE_WAVE", name: "Hue wave", group: "Animated" },
  { id: "RAINDROPS", name: "Raindrops", group: "Animated" },
  { id: "STARLIGHT", name: "Starlight", group: "Animated" },
  { id: "DIGITAL_RAIN", name: "Digital rain", group: "Animated", framebuffer: true },
  { id: "TYPING_HEATMAP", name: "Typing heatmap", group: "Reactive", framebuffer: true, reactive: true },
  { id: "SOLID_REACTIVE_SIMPLE", name: "Glow on press", group: "Reactive", reactive: true },
  { id: "SOLID_REACTIVE", name: "Hue flash", group: "Reactive", reactive: true },
  { id: "SOLID_REACTIVE_WIDE", name: "Wide glow", group: "Reactive", reactive: true },
  { id: "SOLID_REACTIVE_CROSS", name: "Cross", group: "Reactive", reactive: true },
  { id: "SOLID_REACTIVE_NEXUS", name: "Nexus", group: "Reactive", reactive: true },
  { id: "SPLASH", name: "Splash", group: "Reactive", reactive: true },
  { id: "MULTISPLASH", name: "Multisplash", group: "Reactive", reactive: true },
  { id: "SOLID_SPLASH", name: "Solid splash", group: "Reactive", reactive: true },
];

export const maxBrightness = 175;

export const defaultLighting = Object.freeze({
  effect: "SOLID_COLOR",
  enabled: [],
  hue: 0,
  saturation: 255,
  speed: 127,
  brightness: maxBrightness,
  timeout: 0,
  layerColors: true,
  applyOnBoot: false,
  ripple: Object.freeze({ enabled: false, color: "white", hue: 0, saturation: 0, speed: 6, width: 20, skipUnlit: false }),
});

const configBegin = "/* layout-editor: lighting begin */";
const configEnd = "/* layout-editor: lighting end */";
const blockPattern = /\n?\/\* layout-editor: lighting begin \*\/[\s\S]*?\/\* layout-editor: lighting end \*\/\n?/;
const keymapBlockPattern = /\/\* layout-editor: lighting begin \*\/[\s\S]*?\/\* layout-editor: lighting end \*\/\n\n?/;
const callLine = "  layout_editor_lighting(); /* layout-editor: lighting */\n";

export function effectById(id) {
  return effects.find((effect) => effect.id === id) ?? effects[0];
}

function escapeName(name) {
  return name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function definePattern(name) {
  return new RegExp(`^([ \\t]*#define[ \\t]+${escapeName(name)})(?:[ \\t]+([^\\n]*?))?[ \\t]*$`, "gm");
}

function lastDefine(text, name) {
  const matches = [...text.matchAll(definePattern(name))];
  return matches.length ? matches.at(-1)[2] ?? "" : undefined;
}

function numberDefine(text, name, fallback) {
  const value = lastDefine(text, name);
  const parsed = value === undefined ? NaN : Number.parseInt(value.replace(/[()]/g, ""), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function enabledEffects(text) {
  return effects.filter((effect) => !effect.builtIn && lastDefine(text, `ENABLE_RGB_MATRIX_${effect.id}`) !== undefined).map((effect) => effect.id);
}

export function parseLightingConfig(text) {
  const mode = lastDefine(text, "RGB_MATRIX_DEFAULT_MODE")?.match(/RGB_MATRIX_(\w+)/)?.[1];
  const effect = effects.some((known) => known.id === mode) ? mode : defaultLighting.effect;
  const speedFallback = numberDefine(text, "RGB_MATRIX_STARTUP_SPD", defaultLighting.speed);
  return {
    effect,
    enabled: enabledEffects(text).filter((id) => id !== effect),
    hue: numberDefine(text, "RGB_MATRIX_DEFAULT_HUE", defaultLighting.hue),
    saturation: numberDefine(text, "RGB_MATRIX_DEFAULT_SAT", defaultLighting.saturation),
    speed: numberDefine(text, "RGB_MATRIX_DEFAULT_SPD", speedFallback),
    brightness: numberDefine(text, "RGB_MATRIX_DEFAULT_VAL", defaultLighting.brightness),
    timeout: Math.round(numberDefine(text, "RGB_MATRIX_TIMEOUT", 0) / 60000),
  };
}

function wantedEffects(settings) {
  return [...new Set([settings.effect, ...settings.enabled])].filter((id) => !effectById(id).builtIn);
}

function withoutUndefs(text, ids) {
  return ids.reduce((current, id) => current.replace(new RegExp(`^[ \\t]*#undef[ \\t]+ENABLE_RGB_MATRIX_${id}[ \\t]*\\n?`, "gm"), ""), text);
}

function configValues(settings) {
  return {
    RGB_MATRIX_DEFAULT_MODE: `RGB_MATRIX_${settings.effect}`,
    RGB_MATRIX_DEFAULT_HUE: String(settings.hue),
    RGB_MATRIX_DEFAULT_SAT: String(settings.saturation),
    RGB_MATRIX_DEFAULT_SPD: String(settings.speed),
    RGB_MATRIX_DEFAULT_VAL: String(settings.brightness),
    RGB_MATRIX_TIMEOUT: String(settings.timeout * 60000),
  };
}

function replaceDefine(text, name, value) {
  return text.replace(definePattern(name), (whole, head) => `${head} ${value}`);
}

function flagDefines(settings, ids) {
  const chosen = ids.map(effectById);
  const flags = [];
  if (settings.ripple.enabled || chosen.some((effect) => effect.reactive)) flags.push("RGB_MATRIX_KEYPRESSES");
  if (chosen.some((effect) => effect.framebuffer)) flags.push("RGB_MATRIX_FRAMEBUFFER_EFFECTS");
  return flags;
}

function managedLines(outside, settings, ids) {
  const lines = [];
  Object.entries(configValues(settings)).forEach(([name, value]) => {
    if (lastDefine(outside, name) === undefined) lines.push(`#undef ${name}`, `#define ${name} ${value}`);
  });
  flagDefines(settings, ids).filter((name) => lastDefine(outside, name) === undefined).forEach((name) => lines.push(`#define ${name}`));
  ids.filter((id) => lastDefine(outside, `ENABLE_RGB_MATRIX_${id}`) === undefined).forEach((id) => lines.push(`#define ENABLE_RGB_MATRIX_${id}`));
  return lines;
}

export function withLightingConfig(text, settings) {
  const ids = wantedEffects(settings);
  const blockMatch = text.match(blockPattern);
  const at = blockMatch ? blockMatch.index : -1;
  const stripped = blockMatch ? text.slice(0, at) + (blockMatch[0].startsWith("\n") && blockMatch[0].endsWith("\n") ? "\n" : "") + text.slice(at + blockMatch[0].length) : text;
  const updated = Object.entries(configValues(settings)).reduce((current, [name, value]) => replaceDefine(current, name, value), withoutUndefs(stripped, ids));
  const block = `${configBegin}\n${managedLines(updated, settings, ids).join("\n")}\n${configEnd}\n`;
  if (!updated.trim()) return block;
  const separator = updated.endsWith("\n\n") ? "" : updated.endsWith("\n") ? "\n" : "\n\n";
  return `${updated}${separator}${block}`;
}

function blockDefine(block, name, fallback) {
  return numberDefine(block, `LAYOUT_EDITOR_${name}`, fallback);
}

const rippleColors = ["white", "complementary", "custom"];

export function parseKeymapLighting(source) {
  const block = source.match(keymapBlockPattern)?.[0];
  if (!block) return { layerColors: true, applyOnBoot: false, ripple: { ...defaultLighting.ripple } };
  return {
    layerColors: blockDefine(block, "LAYER_COLORS", 1) === 1,
    applyOnBoot: blockDefine(block, "APPLY_ON_BOOT", 0) === 1,
    ripple: {
      enabled: blockDefine(block, "RIPPLE", 0) === 1,
      color: rippleColors[blockDefine(block, "RIPPLE_COLOR", 0)] ?? "white",
      hue: blockDefine(block, "RIPPLE_HUE", 0),
      saturation: blockDefine(block, "RIPPLE_SAT", 0),
      speed: blockDefine(block, "RIPPLE_SPEED", defaultLighting.ripple.speed),
      width: blockDefine(block, "RIPPLE_WIDTH", defaultLighting.ripple.width),
      skipUnlit: blockDefine(block, "RIPPLE_SKIP_UNLIT", 0) === 1,
    },
  };
}

export function lightingSettings(configText, keymapSource) {
  return { ...defaultLighting, ...parseLightingConfig(configText), ...parseKeymapLighting(keymapSource) };
}

export function withoutKeymapLighting(source) {
  return source.replace(keymapBlockPattern, "").replace(callLine, "");
}

function needsKeymapBlock(settings) {
  return settings.ripple.enabled || settings.applyOnBoot || !settings.layerColors;
}

function settingDefines(settings) {
  const ripple = settings.ripple;
  const values = {
    LAYER_COLORS: settings.layerColors ? 1 : 0,
    APPLY_ON_BOOT: settings.applyOnBoot ? 1 : 0,
    RIPPLE: ripple.enabled ? 1 : 0,
    RIPPLE_COLOR: Math.max(0, rippleColors.indexOf(ripple.color)),
    RIPPLE_HUE: ripple.hue,
    RIPPLE_SAT: ripple.saturation,
    RIPPLE_SPEED: ripple.speed,
    RIPPLE_WIDTH: ripple.width,
    RIPPLE_SKIP_UNLIT: ripple.skipUnlit ? 1 : 0,
  };
  return Object.entries(values).map(([name, value]) => `#define LAYOUT_EDITOR_${name} ${value}`).join("\n");
}

function bootCode(settings) {
  const lines = ["    static bool applied = false;", "    if (applied) return;", "    applied = true;", "    keyboard_config.disable_layer_led = !LAYOUT_EDITOR_LAYER_COLORS;"];
  if (settings.applyOnBoot) lines.push("    rgb_matrix_mode_noeeprom(RGB_MATRIX_DEFAULT_MODE);", "    rgb_matrix_sethsv_noeeprom(RGB_MATRIX_DEFAULT_HUE, RGB_MATRIX_DEFAULT_SAT, RGB_MATRIX_DEFAULT_VAL);", "    rgb_matrix_set_speed_noeeprom(RGB_MATRIX_DEFAULT_SPD);");
  return `static void layout_editor_boot(void) {\n${lines.join("\n")}\n}\n`;
}

function rippleWave(color) {
  if (color === "complementary") return "HSV wave = unlit ? (HSV){0, 0, 255} : (HSV){base.h + 128, base.s, 255};";
  if (color === "custom") return "HSV wave = {LAYOUT_EDITOR_RIPPLE_HUE, LAYOUT_EDITOR_RIPPLE_SAT, 255};";
  return "HSV wave = {0, 0, 255};";
}

const rippleHelpers = `static uint16_t layout_editor_sqrt(uint32_t value) {
    uint32_t root = 0;
    uint32_t bit = 1UL << 30;
    while (bit > value) bit >>= 2;
    while (bit) {
        if (value >= root + bit) {
            value -= root + bit;
            root = (root >> 1) + bit;
        } else {
            root >>= 1;
        }
        bit >>= 2;
    }
    return root;
}

static uint8_t layout_editor_ripple_strength(uint8_t led) {
    uint8_t strongest = 0;
    for (uint8_t hit = 0; hit < g_last_hit_tracker.count; hit++) {
        uint32_t radius = (uint32_t)g_last_hit_tracker.tick[hit] * LAYOUT_EDITOR_RIPPLE_SPEED / 32;
        if (radius >= 255) continue;
        int32_t dx = (int32_t)g_led_config.point[led].x - g_last_hit_tracker.x[hit];
        int32_t dy = (int32_t)g_led_config.point[led].y - g_last_hit_tracker.y[hit];
        uint32_t distance = layout_editor_sqrt((uint32_t)(dx * dx + dy * dy));
        uint32_t offset = distance > radius ? distance - radius : radius - distance;
        if (offset >= LAYOUT_EDITOR_RIPPLE_WIDTH) continue;
        uint32_t ring = (LAYOUT_EDITOR_RIPPLE_WIDTH - offset) * 255 / LAYOUT_EDITOR_RIPPLE_WIDTH;
        uint8_t strength = ring * (255 - radius) / 255;
        if (strength > strongest) strongest = strength;
    }
    return strongest;
}

static HSV layout_editor_layer_hsv(uint8_t led) {
    uint8_t layer = biton32(layer_state);
    if (keyboard_config.disable_layer_led || layer >= sizeof(ledmap) / sizeof(ledmap[0])) return (HSV){0, 0, 0};
    return (HSV){pgm_read_byte(&ledmap[layer][led][0]), pgm_read_byte(&ledmap[layer][led][1]), pgm_read_byte(&ledmap[layer][led][2])};
}

static uint8_t layout_editor_mix(uint8_t from, uint8_t to, uint8_t amount, uint8_t value) {
    int32_t mixed = from + ((int32_t)to - from) * amount / 255;
    return mixed * value / 255;
}
`;

function rippleLoop(ripple) {
  const lines = [
    "uint8_t strength = layout_editor_ripple_strength(led);",
    "if (!strength) continue;",
    "HSV base = layout_editor_layer_hsv(led);",
    "bool unlit = !base.h && !base.s && !base.v;",
    ripple.skipUnlit ? "if (unlit) continue;" : "",
    rippleWave(ripple.color),
    "RGB from = unlit ? (RGB){0, 0, 0} : hsv_to_rgb(base);",
    "RGB to = hsv_to_rgb(wave);",
    "rgb_matrix_set_color(led, layout_editor_mix(from.r, to.r, strength, value), layout_editor_mix(from.g, to.g, strength, value), layout_editor_mix(from.b, to.b, strength, value));",
  ];
  return lines.filter(Boolean).map((line) => `        ${line}`).join("\n");
}

function rippleCode(settings) {
  const loop = rippleLoop(settings.ripple);
  return `${rippleHelpers}
static void layout_editor_ripple(void) {
    if (!g_last_hit_tracker.count) return;
    uint8_t value = rgb_matrix_get_val();
    for (uint8_t led = 0; led < RGB_MATRIX_LED_COUNT; led++) {
${loop}
    }
}
`;
}

function lightingFunction(settings) {
  const boot = settings.applyOnBoot || !settings.layerColors;
  const calls = [boot ? "    layout_editor_boot();" : "", settings.ripple.enabled ? "#ifdef RGB_MATRIX_KEYREACTIVE_ENABLED\n    layout_editor_ripple();\n#endif" : ""].filter(Boolean);
  return `static void layout_editor_lighting(void) {\n${calls.join("\n")}\n}\n`;
}

export function keymapLightingBlock(settings) {
  const parts = [settingDefines(settings), ""];
  if (settings.applyOnBoot || !settings.layerColors) parts.push(bootCode(settings));
  if (settings.ripple.enabled) parts.push(`#ifdef RGB_MATRIX_KEYREACTIVE_ENABLED\n${rippleCode(settings)}#endif\n`);
  parts.push(lightingFunction(settings));
  return `${configBegin}\n${parts.join("\n")}${configEnd}\n\n`;
}

function indicatorsFunction(source) {
  const start = source.search(/bool\s+rgb_matrix_indicators_user\s*\(\s*void\s*\)\s*\{/);
  if (start < 0) return null;
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth += 1;
    if (source[i] === "}") depth -= 1;
    if (depth === 0) return { start, open, close: i };
  }
  return null;
}

function withCallLine(source, found) {
  const body = source.slice(found.open, found.close);
  const returnAt = body.lastIndexOf("return true;");
  const at = returnAt < 0 ? found.close : found.open + body.lastIndexOf("\n", returnAt) + 1;
  return source.slice(0, at) + callLine + source.slice(at);
}

function withLedSupport(source) {
  if (hasLedmap(source)) return source;
  if (hasCustomLighting(source)) throw new Error("keymap.c has its own lighting code, so the layout editor can't add lighting features to it");
  return withLayerKeyColors(source, 0, Array(72).fill([0, 0, 0]));
}

export function withKeymapLighting(source, settings) {
  const stripped = withoutKeymapLighting(source);
  if (!needsKeymapBlock(settings)) return stripped;
  const prepared = withLedSupport(stripped);
  const found = indicatorsFunction(prepared);
  if (!found) throw new Error("keymap.c has no rgb_matrix_indicators_user function");
  const withBlock = prepared.slice(0, found.start) + keymapLightingBlock(settings) + prepared.slice(found.start);
  return withCallLine(withBlock, indicatorsFunction(withBlock));
}

export function rippleRadius(ageMs, speed) {
  return Math.floor((ageMs * speed) / 32);
}

export function rippleStrength(point, hits, now, ripple) {
  let strongest = 0;
  hits.forEach((hit) => {
    const radius = rippleRadius(now - hit.time, ripple.speed);
    if (radius >= 255 || radius < 0) return;
    const offset = Math.abs(Math.floor(Math.hypot(point.x - hit.x, point.y - hit.y)) - radius);
    if (offset >= ripple.width) return;
    const ring = Math.floor(((ripple.width - offset) * 255) / ripple.width);
    strongest = Math.max(strongest, Math.floor((ring * (255 - radius)) / 255));
  });
  return strongest;
}
