import { basicLabel, canonicalCode, isKnownBasic, modifierNames, modifierSymbols } from "./keycodes.js";

const layerFunctions = ["MO", "TG", "TO", "TT", "OSL", "DF"];

const wrapperAliases = {
  C: "LCTL", S: "LSFT", A: "LALT", G: "LGUI", LCMD: "LGUI", LWIN: "LGUI", LOPT: "LALT",
  RCMD: "RGUI", RWIN: "RGUI", ROPT: "RALT", ALGR: "RALT",
};

const modTapAliases = {
  LCTL_T: "LCTL", LSFT_T: "LSFT", LALT_T: "LALT", LGUI_T: "LGUI", RCTL_T: "RCTL", RSFT_T: "RSFT",
  RALT_T: "RALT", RGUI_T: "RGUI", LCMD_T: "LGUI", LWIN_T: "LGUI", LOPT_T: "LALT", RCMD_T: "RGUI",
  RWIN_T: "RGUI", ROPT_T: "RALT", ALGR_T: "RALT", CTL_T: "LCTL", SFT_T: "LSFT", ALT_T: "LALT", GUI_T: "LGUI",
};

function tokenize(text) {
  return text.match(/[A-Za-z_][A-Za-z0-9_]*|\d+|[(),|]/g) ?? [];
}

function parseExpression(tokens, position) {
  const name = tokens[position];
  if (tokens[position + 1] !== "(") return { tree: { name, args: [] }, next: position + 1 };
  const args = [];
  let cursor = position + 2;
  let current = [];
  while (cursor < tokens.length && tokens[cursor] !== ")") {
    if (tokens[cursor] === ",") {
      args.push(current);
      current = [];
      cursor += 1;
      continue;
    }
    if (tokens[cursor] === "|") {
      cursor += 1;
      continue;
    }
    const parsed = parseExpression(tokens, cursor);
    current.push(parsed.tree);
    cursor = parsed.next;
  }
  if (tokens[cursor] !== ")") throw new Error("unbalanced");
  args.push(current);
  return { tree: { name, args }, next: cursor + 1 };
}

function parseModMask(group) {
  const mods = group.map((item) => item.name.replace(/^MOD_/, ""));
  if (!mods.every((mod) => modifierNames.includes(mod))) throw new Error("bad mod");
  return mods;
}

function single(group) {
  if (group.length !== 1) throw new Error("bad arg");
  return group[0];
}

function parseLayer(group) {
  const layer = Number(single(group).name);
  if (!Number.isInteger(layer)) throw new Error("bad layer");
  return layer;
}

function toBasic(tree) {
  const wrapper = wrapperAliases[tree.name] ?? tree.name;
  if (tree.args.length === 0) return { kind: "basic", code: canonicalCode(tree.name), mods: [] };
  if (!modifierNames.includes(wrapper) || tree.args.length !== 1) throw new Error("not basic");
  const inner = toBasic(single(tree.args[0]));
  return { ...inner, mods: [wrapper, ...inner.mods] };
}

function toNode(tree) {
  if (tree.name === "MT") return { kind: "modtap", mods: parseModMask(tree.args[0]), tap: toBasic(single(tree.args[1])) };
  if (modTapAliases[tree.name]) return { kind: "modtap", mods: [modTapAliases[tree.name]], tap: toBasic(single(tree.args[0])) };
  if (tree.name === "LT") return { kind: "layertap", layer: parseLayer(tree.args[0]), tap: toBasic(single(tree.args[1])) };
  if (layerFunctions.includes(tree.name)) return { kind: "layer", fn: tree.name, layer: parseLayer(tree.args[0]) };
  if (tree.name === "OSM") return { kind: "osm", mods: parseModMask(tree.args[0]) };
  return toBasic(tree);
}

export function keycodeWarnings(node, knownCustom) {
  const known = (code) => isKnownBasic(code) || knownCustom.includes(code) || /^(KC|QK|RGB|MS|KC_KP|LED|TOGGLE|HYPR|MEH)_?[A-Z0-9_]*$/.test(code) && code === code.toUpperCase();
  const warnings = [];
  const tap = node.kind === "modtap" || node.kind === "layertap" ? node.tap : node.kind === "basic" ? node : null;
  if (tap && !known(tap.code)) warnings.push(`“${tap.code}” is not a keycode this editor knows; check the spelling (QMK keycodes are upper case).`);
  if ((node.kind === "modtap" || node.kind === "layertap") && node.tap.mods.length) warnings.push("QMK ignores modifiers on the tap key of a tap/hold key.");
  if (node.kind === "raw") warnings.push("Custom code: shown as-is. Make sure it compiles in QMK (e.g. tap dance needs its own code in keymap.c).");
  return warnings;
}

export function isValidKeycodeText(text) {
  if (!/^[A-Za-z0-9_(),|\s]+$/.test(text)) return false;
  let depth = 0;
  for (const char of text) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (depth < 0 || (char === "," && depth === 0)) return false;
  }
  return depth === 0 && /^[A-Za-z_]/.test(text.trim());
}

export function parseKeycode(text) {
  const trimmed = text.trim();
  try {
    const tokens = tokenize(trimmed);
    const parsed = parseExpression(tokens, 0);
    if (parsed.next !== tokens.length) throw new Error("trailing");
    return toNode(parsed.tree);
  } catch {
    return { kind: "raw", text: trimmed };
  }
}

function formatBasic(node) {
  return node.mods.reduceRight((inner, mod) => `${mod}(${inner})`, node.code);
}

function formatMask(mods) {
  return mods.map((mod) => `MOD_${mod}`).join(" | ");
}

export function formatKeycode(node) {
  if (node.kind === "basic") return formatBasic(node);
  if (node.kind === "modtap") return `MT(${formatMask(node.mods)}, ${formatBasic(node.tap)})`;
  if (node.kind === "layertap") return `LT(${node.layer}, ${formatBasic(node.tap)})`;
  if (node.kind === "layer") return `${node.fn}(${node.layer})`;
  if (node.kind === "osm") return `OSM(${formatMask(node.mods)})`;
  return node.text;
}

function modSymbols(mods) {
  return mods.map((mod) => modifierSymbols[mod]).join("");
}

function basicText(node) {
  return modSymbols(node.mods) + basicLabel(node.code);
}

const layerVerbs = { MO: "Hold", TG: "Toggle", TO: "Go to", TT: "Tap-toggle", OSL: "One-shot", DF: "Default" };

export function describeKeycode(text) {
  const node = parseKeycode(text);
  if (node.kind === "basic") return { tap: basicText(node), hold: "", kind: node.code === "KC_TRANSPARENT" ? "transparent" : node.code === "KC_NO" ? "none" : "basic" };
  if (node.kind === "modtap") return { tap: basicText(node.tap), hold: modSymbols(node.mods), kind: "modtap" };
  if (node.kind === "layertap") return { tap: basicText(node.tap), hold: `L${node.layer}`, kind: "layertap", layer: node.layer };
  if (node.kind === "layer") return { tap: `${layerVerbs[node.fn]} L${node.layer}`, hold: "", kind: "layer", layer: node.layer };
  if (node.kind === "osm") return { tap: `OS ${modSymbols(node.mods)}`, hold: "", kind: "osm" };
  return { tap: node.text, hold: "", kind: "raw" };
}

export { layerFunctions, layerVerbs };
