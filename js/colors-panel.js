import { layerColor } from "./board.js";
import { OFF, clearedColors, colorsByType, curatedPalette, defaultTypeColors, filledColors, gradientColors, hexToHsv, hsvToHex, isOff, keyTypes, keysLeadingTo, litCount, sameColor, usedColors } from "./colors.js";
import { keyCenter, layouts } from "./geometry.js";
import { element, icon } from "./ui.js";

const typeColorsKey = "typeColors";
const keyPositions = layouts.split.keys.map(keyCenter);
const memory = { color: [150, 200, 255], gradientTo: [213, 255, 255], leadsTo: 1, copyFrom: 0, typeColors: loadTypeColors(), layerKeysUseTarget: true };

function loadTypeColors() {
  try {
    return { ...defaultTypeColors, ...JSON.parse(localStorage.getItem(typeColorsKey) ?? "{}") };
  } catch {
    return { ...defaultTypeColors };
  }
}

function saveTypeColors() {
  localStorage.setItem(typeColorsKey, JSON.stringify(memory.typeColors));
}

function focusable(node, marker) {
  node.dataset.focus = marker;
  return node;
}

function button(label, iconName, onClick, options = {}) {
  const created = focusable(element("button", { type: "button", className: options.className ?? "quiet" }, [iconName ? icon(iconName) : null, label]), options.focus ?? label);
  if (options.tip) created.dataset.tip = options.tip;
  if (options.disabled) created.disabled = true;
  created.addEventListener("click", onClick);
  return created;
}

function field(title, children, aside = null) {
  const heading = element("div", { className: "field-head" }, [element("span", { className: "field-title", textContent: title }), aside]);
  return element("section", { className: "field" }, [heading, ...children]);
}

export function layerCardColor(layer) {
  return hexToHsv(layerColor(layer));
}

function targetsOf(view) {
  if (view.selection.length) return view.selection;
  return view.selected === null ? [] : [view.selected];
}

function scopeOf(targets) {
  return targets.length ? targets : [...Array(72).keys()];
}

function swatchStyle(color) {
  return isOff(color) ? "" : `--swatch: ${hsvToHex(color)}`;
}

function swatch(color, onPick, label) {
  const created = element("button", { type: "button", className: `swatch${isOff(color) ? " off" : ""}${sameColor(color, memory.color) ? " current" : ""}`, style: swatchStyle(color), ariaLabel: label ?? hsvToHex(color) });
  created.dataset.color = color.join(",");
  created.dataset.tip = label ?? `${hsvToHex(color)}  ·  HSV ${color.join(" ")}`;
  created.addEventListener("click", () => onPick(color));
  return created;
}

function head(view) {
  const lit = litCount(view.colors);
  const title = element("h2", { id: "editor-title", textContent: view.layer === 0 ? "Base layer colors" : `Layer ${view.layer} colors` });
  const chip = element("span", { className: "layer-chip", style: `--chip: ${layerColor(view.layer)}`, textContent: `L${view.layer}` });
  return element("header", { className: "editor-head" }, [element("div", { className: "head-text" }, [title, element("p", { className: "meta" }, [chip, element("span", { className: "lit-count", textContent: `${lit} of 72 keys lit` })])])]);
}

function targetLine(targets, actions) {
  if (!targets.length) return element("p", { className: "paint-target empty" }, [icon("info"), element("span", { textContent: "Pick a color, then click keys to paint · Shift or drag for several" })]);
  const clear = button("", "x", actions.onDeselect, { className: "icon-button quiet", focus: "deselect", tip: "Clear selection · Esc" });
  clear.ariaLabel = "Clear selection";
  return element("p", { className: "paint-target" }, [element("span", { className: "target-dot" }), element("span", { textContent: `Painting ${targets.length} key${targets.length === 1 ? "" : "s"}` }), clear]);
}

function slider(name, value, track, onInput, onCommit) {
  const input = focusable(element("input", { type: "range", min: "0", max: "255", value: String(value), className: `hsv-slider ${name}` }), `slider-${name}`);
  input.style.setProperty("--track", track);
  input.ariaLabel = { hue: "Hue", sat: "Saturation", val: "Brightness" }[name];
  input.addEventListener("input", () => onInput(Number(input.value)));
  input.addEventListener("change", () => onCommit(Number(input.value)));
  return element("label", { className: "slider-row" }, [element("span", { textContent: { hue: "H", sat: "S", val: "V" }[name] }), input, element("output", { textContent: String(value) })]);
}

function sliderTracks(color) {
  const [hue, saturation] = color;
  return {
    hue: "linear-gradient(90deg, #f00, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00)",
    sat: `linear-gradient(90deg, #fff, ${hsvToHex([hue, 255, 255])})`,
    val: `linear-gradient(90deg, #000, ${hsvToHex([hue, saturation, 255])})`,
  };
}

function updatePickerPreview(card, color) {
  const tracks = sliderTracks(color);
  card.querySelector(".color-now").style.setProperty("--swatch", hsvToHex(color));
  card.querySelector(".color-now").classList.toggle("off", isOff(color));
  card.querySelector(".hex-input").value = isOff(color) ? "" : hsvToHex(color);
  ["hue", "sat", "val"].forEach((name, i) => {
    const input = card.querySelector(`.hsv-slider.${name}`);
    input.style.setProperty("--track", tracks[name]);
    input.nextElementSibling.textContent = String(color[i]);
  });
}

function hexField(color, onCommit) {
  const input = focusable(element("input", { type: "text", className: "hex-input", value: isOff(color) ? "" : hsvToHex(color), placeholder: "no color", spellcheck: false, ariaLabel: "Hex color" }), "hex");
  input.addEventListener("change", () => {
    const valid = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(input.value.trim());
    input.classList.toggle("invalid", !valid && input.value.trim() !== "");
    if (valid) onCommit(hexToHsv(input.value.trim()));
  });
  return input;
}

function pickerCard(view, targets, actions) {
  const pick = (color) => {
    memory.color = color;
    if (targets.length) actions.onColors(filledColors(view.colors, targets, color), targets);
    else actions.onRefresh();
  };
  const card = element("div", { className: "picker-card" });
  const preview = (channel) => (value) => {
    const color = memory.color.map((part, i) => (i === channel ? value : part));
    updatePickerPreview(card, color);
    if (targets.length) actions.onPreview(targets, color);
  };
  const commit = (channel) => (value) => pick(memory.color.map((part, i) => (i === channel ? value : part)));
  const tracks = sliderTracks(memory.color);
  const eyedropper = button("", "eyedropper", () => actions.onEyedropper(!view.eyedropper), { className: `icon-button${view.eyedropper ? " active" : ""}`, focus: "eyedropper", tip: "Pick a color from a key" });
  eyedropper.ariaLabel = "Eyedropper";
  eyedropper.setAttribute("aria-pressed", String(view.eyedropper));
  const top = element("div", { className: "color-top" }, [element("span", { className: `color-now${isOff(memory.color) ? " off" : ""}`, style: swatchStyle(memory.color) }), hexField(memory.color, pick), eyedropper]);
  const sliders = element("div", { className: "sliders" }, [
    slider("hue", memory.color[0], tracks.hue, preview(0), commit(0)),
    slider("sat", memory.color[1], tracks.sat, preview(1), commit(1)),
    slider("val", memory.color[2], tracks.val, preview(2), commit(2)),
  ]);
  card.append(top, sliders);
  return { card, pick };
}

function swatchesField(view, pick) {
  const used = usedColors(view.allColors).slice(0, 14);
  const rows = [element("div", { className: "swatches" }, [swatch(OFF, pick, "No color"), ...curatedPalette.map((color) => swatch(color, pick))])];
  if (used.length) rows.unshift(element("p", { className: "swatch-label", textContent: "In this layout" }), element("div", { className: "swatches used" }, used.map((color) => swatch(color, pick))), element("p", { className: "swatch-label", textContent: "Palette" }));
  return field("Swatches", rows);
}

function layerOptions(view, selected, skipCurrent) {
  return view.keymap.layers.map((_, layer) => layer).filter((layer) => !skipCurrent || layer !== view.layer).map((layer) => element("option", { value: String(layer), textContent: `Layer ${layer}`, selected: layer === selected }));
}

function layerSelect(view, key, marker, skipCurrent) {
  const options = layerOptions(view, memory[key], skipCurrent);
  const select = focusable(element("select", { ariaLabel: marker }, options), marker);
  if (!options.some((option) => option.selected) && options.length) memory[key] = Number(options[0].value);
  select.addEventListener("change", () => (memory[key] = Number(select.value)));
  return select;
}

function colorInput(value, marker, onChange) {
  const input = focusable(element("input", { type: "color", value: hsvToHex(value), className: "color-input", ariaLabel: marker }), marker);
  input.addEventListener("change", () => onChange(hexToHsv(input.value)));
  return input;
}

function toolRow(label, control, action) {
  return element("div", { className: "tool-row" }, [element("span", { className: "tool-label", textContent: label }), control, action]);
}

function quickTools(view, targets, actions) {
  const scope = scopeOf(targets);
  const where = targets.length ? "selection" : "layer";
  return element("div", { className: "tool-grid" }, [
    button(`Fill ${where}`, "fill", () => actions.onColors(filledColors(view.colors, scope, memory.color), scope), { focus: "fill", tip: "Paint with the current color" }),
    button("Layer color", "layers", () => actions.onColors(filledColors(view.colors, scope, layerCardColor(view.layer)), scope), { focus: "card-color", tip: `Use this layer's card color (${layerColor(view.layer)})` }),
    button(`Clear ${where}`, "ban", () => actions.onColors(clearedColors(view.colors, scope), scope), { focus: "clear-colors", tip: "No color: the LEDs stay dark" }),
  ]);
}

function leadsToRow(view, actions) {
  if (view.keymap.layers.length < 2) return null;
  const select = layerSelect(view, "leadsTo", "leads-to", true);
  const apply = button("Paint", null, () => {
    const indices = keysLeadingTo(view.keymap.layers[view.layer], memory.leadsTo);
    if (!indices.length) return actions.onNotice(`No key on this layer leads to layer ${memory.leadsTo}`);
    actions.onColors(filledColors(view.colors, indices, memory.color), indices);
  }, { focus: "leads-to-apply", tip: "Paint the keys that switch to that layer" });
  return toolRow("Keys to", select, apply);
}

function gradientRow(view, targets, actions) {
  const scope = scopeOf(targets);
  const target = colorInput(memory.gradientTo, "gradient-to", (color) => (memory.gradientTo = color));
  const apply = button("Apply", null, () => actions.onColors(gradientColors(view.colors, scope, memory.color, memory.gradientTo, keyPositions), scope), { focus: "gradient-apply", tip: "Left to right, from the current color to this one" });
  return toolRow("Gradient to", target, apply);
}

function copyRow(view, targets, actions) {
  if (view.keymap.layers.length < 2) return null;
  const select = layerSelect(view, "copyFrom", "copy-from", true);
  const apply = button("Copy", null, () => {
    const source = view.allColors[memory.copyFrom] ?? Array(72).fill(OFF);
    const scope = new Set(scopeOf(targets));
    actions.onColors(view.colors.map((color, index) => (scope.has(index) ? [...source[index]] : color)), [...scope]);
  }, { focus: "copy-apply", tip: "Copy colors from another layer" });
  return toolRow("Copy from", select, apply);
}

function typeRow(type) {
  const input = colorInput(memory.typeColors[type.id] ?? OFF, `type-${type.id}`, (color) => {
    memory.typeColors = { ...memory.typeColors, [type.id]: color };
    saveTypeColors();
  });
  return element("label", { className: "type-row" }, [input, element("span", { textContent: type.name })]);
}

function typeTargetToggle() {
  const box = focusable(element("input", { type: "checkbox", checked: memory.layerKeysUseTarget }), "layer-keys-target");
  box.addEventListener("change", () => (memory.layerKeysUseTarget = box.checked));
  return element("label", { className: "type-row check" }, [box, element("span", { textContent: "Layer keys glow in their target layer's color" })]);
}

function typeColorsForApply() {
  return memory.layerKeysUseTarget ? { ...memory.typeColors, layer: null } : { ...memory.typeColors, layer: memory.typeColors.layer ?? layerCardColor(1) };
}

function byTypeTool(view, targets, actions) {
  const scope = scopeOf(targets);
  const apply = button(`Color ${targets.length ? "selection" : "layer"} by type`, "sparkles", () => {
    const typed = colorsByType(view.keymap.layers[view.layer], typeColorsForApply(), layerCardColor);
    actions.onColors(view.colors.map((color, index) => (scope.includes(index) ? typed[index] : color)), scope);
  }, { className: "primary", focus: "by-type-apply" });
  const reset = button("Reset", null, () => {
    memory.typeColors = { ...defaultTypeColors };
    saveTypeColors();
    actions.onRefresh();
  }, { focus: "by-type-reset" });
  const rows = keyTypes.filter((type) => type.id !== "layer").map(typeRow);
  const details = element("details", { className: "by-type", open: memory.byTypeOpen ?? false }, [
    element("summary", {}, [icon("sparkles"), "Color by key type"]),
    element("div", { className: "type-grid" }, rows),
    typeTargetToggle(),
    element("div", { className: "row" }, [apply, reset]),
  ]);
  details.addEventListener("toggle", () => (memory.byTypeOpen = details.open));
  return details;
}

function smartField(view, targets, actions) {
  return field("Smart fill", [quickTools(view, targets, actions), byTypeTool(view, targets, actions), leadsToRow(view, actions), gradientRow(view, targets, actions), copyRow(view, targets, actions)].filter(Boolean));
}

function lightingField(view, actions) {
  const ripple = view.lighting.ripple.enabled ? "Ripple on key press" : "No ripple";
  const open = button("Lighting & effects…", "sun", actions.onOpenLighting, { className: "lighting-open", focus: "lighting" });
  return field("Keyboard lighting", [element("p", { className: "lighting-summary", textContent: `${ripple} · ${view.lighting.layerColors ? "layer colors on at start" : "layer colors off at start"}` }), open]);
}

function focusedMarker(container) {
  return container.contains(document.activeElement) ? document.activeElement.dataset?.focus : undefined;
}

export function pickColorFromKey(color) {
  if (!isOff(color)) memory.color = [...color];
}

export function currentPaintColor() {
  return [...memory.color];
}

export function renderColorsPanel(container, view, actions) {
  const marker = focusedMarker(container);
  const targets = targetsOf(view);
  const { card, pick } = pickerCard(view, targets, actions);
  const panel = element("div", { className: "colors-panel" }, [head(view), targetLine(targets, actions), card, swatchesField(view, pick), smartField(view, targets, actions), lightingField(view, actions)]);
  container.style.setProperty("--layer-color", layerColor(view.layer));
  container.replaceChildren(panel);
  if (marker) container.querySelector(`[data-focus="${CSS.escape(marker)}"]`)?.focus({ preventScroll: true });
}
