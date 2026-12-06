import { describeKeycode, formatKeycode, isValidKeycodeText, keycodeWarnings, layerFunctions, parseKeycode } from "./keycode.js";
import { basicLabel, canonicalCode, keyGroups, searchText as keySearchText } from "./keycodes.js";
import { keyPlaceName } from "./geometry.js";
import { layerColor } from "./board.js";
import { layerReferences, layerStats, referenceLabel } from "./layer-info.js";
import { keycodeFromEvent } from "./key-capture.js";
import { element, icon } from "./ui.js";

const kindLabels = {
  basic: "Key",
  modtap: "Tap key / hold modifier",
  layertap: "Tap key / hold layer",
  layer: "Layer switch",
  osm: "One-shot modifier",
  raw: "Custom code",
};

const kindConcepts = {
  basic: "Sends one key. Tick modifiers below to send a shortcut such as Ctrl + C from a single key.",
  modtap: "Tap it and it types the key. Hold it and it acts as a modifier (Ctrl, Shift, …) instead. Popular for “home-row mods”.",
  layertap: "Tap it and it types the key. Hold it and another layer is active until you let go, like Shift for a whole set of keys.",
  layer: "Switches to another layer: an alternative set of meanings for every key. Transparent keys on that layer fall through to the layer below.",
  osm: "Press once and the modifier applies to the next key only. No need to hold it.",
  raw: "Any QMK expression (tap dance, macros, …). The editor shows it as-is and writes it back unchanged.",
};

const layerActionHelp = {
  MO: "Active while you hold the key.",
  TG: "Press to turn the layer on, press again to turn it off.",
  TO: "Switches to the layer and stays there; other layers turn off.",
  TT: "Works like hold, but tapping it a few times toggles the layer on.",
  OSL: "Active for the next key press only.",
  DF: "Changes the default base layer.",
};

const layerActionNames = { MO: "Hold", TG: "Toggle", TO: "Go to", TT: "Tap-toggle", OSL: "One-shot", DF: "Set default" };

const modifierRows = [["Left", ["LCTL", "LSFT", "LALT", "LGUI"]], ["Right", ["RCTL", "RSFT", "RALT", "RGUI"]]];
const modifierLabels = { CTL: "Ctrl", SFT: "Shift", ALT: "Alt", GUI: "GUI" };
const eventModifiers = [["ctrlKey", "LCTL"], ["shiftKey", "LSFT"], ["altKey", "LALT"], ["metaKey", "LGUI"]];
const modifierCodes = /^(Shift|Control|Alt|Meta|OS)(Left|Right)$/;

const memory = { search: "", onPick: () => undefined, onCapture: () => undefined };
const captures = new WeakMap();

function tapOf(node) {
  if (node.kind === "basic") return { ...node, mods: [] };
  if (node.kind === "raw") {
    const code = node.text.match(/KC_[A-Z0-9_]+/)?.[0];
    return { kind: "basic", code: code ?? "KC_NO", mods: [] };
  }
  if (node.kind === "modtap" || node.kind === "layertap") return node.tap;
  return { kind: "basic", code: "KC_NO", mods: [] };
}

function convert(node, kind, layerCount) {
  const tap = tapOf(node);
  const layer = Math.min(1, layerCount - 1);
  if (kind === "basic") return node.kind === "basic" ? node : tap;
  if (kind === "modtap") return { kind, mods: node.mods?.length ? node.mods : ["LSFT"], tap };
  if (kind === "layertap") return { kind, layer: node.layer ?? layer, tap };
  if (kind === "layer") return { kind, fn: node.fn ?? "MO", layer: node.layer ?? layer };
  if (kind === "osm") return { kind, mods: node.mods?.length ? node.mods : ["LSFT"] };
  return { kind: "raw", text: formatKeycode(node) };
}

function withTapCode(node, code, mods = []) {
  if (node.kind === "modtap" || node.kind === "layertap") return { ...node, tap: { kind: "basic", code, mods: [] } };
  return { kind: "basic", code, mods };
}

function toggled(mods, mod, on) {
  const order = modifierRows.flatMap(([, names]) => names);
  const without = mods.filter((existing) => existing !== mod);
  const sameSide = without.filter((existing) => existing[0] === mod[0]);
  return on ? order.filter((name) => [...sameSide, mod].includes(name)) : without;
}

function focusable(node, key) {
  node.dataset.focus = key;
  return node;
}

function field(title, children, options = {}) {
  const heading = element("div", { className: "field-head" }, [element("span", { className: "field-title", textContent: title }), options.aside]);
  return element("section", { className: `field ${options.className ?? ""}` }, [heading, ...children]);
}

function note(text, className = "") {
  return element("p", { className: `note ${className}`, textContent: text });
}

function modChip(mod, checked, onToggle) {
  const box = focusable(element("input", { type: "checkbox", checked }), `mod-${mod}`);
  box.dataset.mod = mod;
  box.addEventListener("change", () => onToggle(mod, box.checked));
  return element("label", { className: "chip" }, [box, element("span", { textContent: modifierLabels[mod.slice(1)] })]);
}

function modsField(title, mods, onToggle) {
  const rows = modifierRows.map(([side, names]) => element("div", { className: "mod-row" }, [element("span", { className: "mod-side", textContent: side }), ...names.map((mod) => modChip(mod, mods.includes(mod), onToggle))]));
  return field(title, rows);
}

function layerSelect(current, layerCount, onPick, label) {
  const options = [...Array(layerCount).keys()].map((layer) => element("option", { value: String(layer), textContent: `Layer ${layer}`, selected: layer === current }));
  const select = focusable(element("select", { ariaLabel: label }, options), `layer-${label}`);
  select.addEventListener("change", () => onPick(Number(select.value)));
  return select;
}

function goToLayerButton(layer, onGoToLayer) {
  const button = element("button", { type: "button", className: "link-button" }, [element("span", { className: "dot", style: `--dot: ${layerColor(layer)}` }), `Open layer ${layer}`, icon("arrow-right")]);
  button.addEventListener("click", () => onGoToLayer(layer));
  return button;
}

function pickerGroups(customKeycodes) {
  const macros = customKeycodes.filter((code) => code.startsWith("ST_MACRO_") || !code.startsWith("RGB_")).map((code) => [code, basicLabel(code)]);
  return macros.length ? [...keyGroups, { name: "Custom (from keymap.c)", keys: macros }] : keyGroups;
}

function pickerButton(code, label) {
  return focusable(element("button", { type: "button", textContent: label, title: code }), `pick-${code}`);
}

function pickerSections(query, customKeycodes) {
  return pickerGroups(customKeycodes).flatMap((group) => {
    const keys = group.keys.filter(([code, label]) => !query || keySearchText(code, label).includes(query));
    if (!keys.length) return [];
    return [element("section", {}, [element("h3", { textContent: group.name }), element("div", { className: "grid" }, keys.map(([code, label]) => pickerButton(code, label)))])];
  });
}

function markCurrent(list, currentCode) {
  const code = canonicalCode(currentCode);
  list.querySelector("button.current")?.classList.remove("current");
  if (/^\w+$/.test(code)) list.querySelector(`button[title="${code}"]`)?.classList.add("current");
}

function captureModifiers(event) {
  return eventModifiers.filter(([property]) => event[property]).map(([, mod]) => mod);
}

function stopCapture(button) {
  captures.get(button)?.();
}

function startCapture(button, onCapture) {
  if (captures.has(button)) return stopCapture(button);
  const label = button.querySelector(".capture-label");
  let pendingModifier = null;
  const finish = (code, mods) => {
    stopCapture(button);
    onCapture(code, mods);
  };
  const onKeyDown = (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key === "Escape") return stopCapture(button);
    const code = keycodeFromEvent(event);
    if (modifierCodes.test(event.code)) pendingModifier = code;
    else if (code) finish(code, captureModifiers(event));
  };
  const onKeyUp = (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (pendingModifier && keycodeFromEvent(event) === pendingModifier) finish(pendingModifier, []);
  };
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp, true);
  button.addEventListener("blur", () => stopCapture(button), { once: true });
  button.classList.add("listening");
  label.textContent = "Listening… press a key (Esc cancels)";
  captures.set(button, () => {
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("keyup", onKeyUp, true);
    button.classList.remove("listening");
    label.textContent = "Press a key";
    captures.delete(button);
  });
}

function captureButton() {
  const button = focusable(element("button", { type: "button", className: "capture" }, [icon("keyboard"), element("span", { className: "capture-label", textContent: "Press a key" })]), "capture");
  button.dataset.tip = "Press a key (or a shortcut like Ctrl + C) on your own keyboard to assign it.\nUses the key’s position on a US layout.";
  button.addEventListener("click", () => startCapture(button, (code, mods) => memory.onCapture(code, mods)));
  return button;
}

function buildPicker(customKeycodes) {
  const search = focusable(element("input", { type: "search", placeholder: "Search keys: enter, f5, vol, macro…", value: memory.search, ariaLabel: "Search keys" }), "search");
  const list = element("div", { className: "picker", tabIndex: -1 });
  const fill = () => {
    memory.search = search.value;
    const found = pickerSections(search.value.trim().toLowerCase(), customKeycodes);
    list.replaceChildren(...(found.length ? found : [note("No matching keys. You can still type any QMK keycode into the QMK code field below.")]));
    markCurrent(list, memory.currentCode ?? "");
  };
  search.addEventListener("input", fill);
  search.addEventListener("keydown", (event) => event.key === "ArrowDown" && (event.preventDefault(), list.querySelector("button")?.focus()));
  list.addEventListener("click", (event) => {
    const button = event.target.closest("button[title]");
    if (button) memory.onPick(button.title);
  });
  fill();
  const picker = field("Assign a key", [element("div", { className: "search-row" }, [element("div", { className: "search-box" }, [icon("search"), search]), captureButton()]), list], { className: "picker-field" });
  picker.dataset.custom = customKeycodes.join(",");
  return picker;
}

function updatePicker(slot, currentCode, customKeycodes) {
  memory.currentCode = currentCode;
  const signature = customKeycodes.join(",");
  if (slot.firstElementChild?.dataset.custom !== signature) slot.replaceChildren(buildPicker(customKeycodes));
  markCurrent(slot.querySelector(".picker"), currentCode);
}

function kindField(node, layerCount, emit) {
  const options = Object.entries(kindLabels).map(([kind, label]) => element("option", { value: kind, textContent: label, selected: node.kind === kind }));
  const select = focusable(element("select", { ariaLabel: "Key type" }, options), "kind");
  select.addEventListener("change", () => emit(convert(node, select.value, layerCount)));
  select.title = kindConcepts[node.kind];
  return field("Type", [select]);
}

function rawField(text, onCommit) {
  const input = focusable(element("input", { type: "text", value: text, spellcheck: false, ariaLabel: "QMK keycode" }), "raw");
  const error = element("p", { className: "note error-text", role: "alert" });
  input.addEventListener("change", () => {
    const value = input.value.trim();
    if (isValidKeycodeText(value)) return onCommit(value);
    error.textContent = "Not a single keycode: use letters, digits, _, ( ), | and commas inside parentheses only.";
    input.classList.add("invalid");
  });
  return field("QMK code", [input, error], { aside: element("span", { className: "field-hint", textContent: "Enter to apply" }), className: "raw-field" });
}

function layerActionField(node, context, emit) {
  const options = layerFunctions.map((fn) => element("option", { value: fn, textContent: `${layerActionNames[fn]} (${fn})`, selected: node.fn === fn }));
  const fnSelect = focusable(element("select", { ariaLabel: "Layer action" }, options), "layer-fn");
  fnSelect.addEventListener("change", () => emit({ ...node, fn: fnSelect.value }));
  const row = element("div", { className: "row" }, [fnSelect, layerSelect(node.layer, context.layerCount, (layer) => emit({ ...node, layer }), "Target layer")]);
  return field("Action", [row, note(layerActionHelp[node.fn] ?? ""), goToLayerButton(node.layer, context.onGoToLayer)]);
}

function holdLayerField(node, context, emit) {
  const select = layerSelect(node.layer, context.layerCount, (layer) => emit({ ...node, layer }), "Hold layer");
  return field("Hold activates", [select, goToLayerButton(node.layer, context.onGoToLayer)]);
}

function keepSome(mods, next) {
  return next.length ? next : mods;
}

function kindSpecificFields(node, context, emit) {
  const fields = [];
  if (node.kind === "basic") fields.push(modsField("Modifiers sent with the key", node.mods, (mod, on) => emit({ ...node, mods: toggled(node.mods, mod, on) })));
  if (node.kind === "modtap") fields.push(modsField("Hold acts as", node.mods, (mod, on) => emit({ ...node, mods: keepSome(node.mods, toggled(node.mods, mod, on)) })));
  if (node.kind === "osm") fields.push(modsField("One-shot modifiers", node.mods, (mod, on) => emit({ ...node, mods: keepSome(node.mods, toggled(node.mods, mod, on)) })));
  if (node.kind === "layertap") fields.push(holdLayerField(node, context, emit));
  if (node.kind === "layer") fields.push(layerActionField(node, context, emit));
  return fields;
}

function quickButton(label, iconName, tip, onClick) {
  const button = focusable(element("button", { type: "button", className: "quiet" }, [icon(iconName), label]), `quick-${label}`);
  button.dataset.tip = tip;
  button.addEventListener("click", onClick);
  return button;
}

function quickField(onSet) {
  return field("Clear", [
    element("div", { className: "row" }, [
      quickButton("Transparent", "transparent", "Fall through to the layer below (KC_TRANSPARENT).\nShortcut: Delete", () => onSet("KC_TRANSPARENT")),
      quickButton("Block", "ban", "Do nothing on this layer (KC_NO).", () => onSet("KC_NO")),
    ]),
  ]);
}

function capPreview(description, layer) {
  const parts = [element("span", { className: "tap", textContent: description.kind === "transparent" ? "▽" : description.tap })];
  if (description.hold) parts.push(element("span", { className: "hold", textContent: description.hold }));
  const preview = element("div", { className: `cap-preview ${description.kind}`, ariaHidden: "true" }, parts);
  preview.style.setProperty("--layer-color", layerColor(layer));
  if (description.layer !== undefined) preview.style.setProperty("--target-color", layerColor(description.layer));
  return preview;
}

function keyTitle(description) {
  if (description.kind === "transparent") return "Transparent";
  if (description.kind === "none") return "Disabled";
  return description.hold ? `${description.tap} / ${description.hold}` : description.tap;
}

function layerChip(layer) {
  const chip = element("span", { className: "layer-chip", textContent: `Layer ${layer}` });
  chip.style.setProperty("--chip", layerColor(layer));
  return chip;
}

function behaviourSentence(node, description, inherited) {
  if (description.kind === "transparent") return inherited ? `Falls through to the layer below: “${inherited}” on the base layer.` : "Falls through to the layer below.";
  if (description.kind === "none") return "Does nothing on this layer.";
  if (node.kind === "modtap") return `Tap: ${description.tap} · Hold: ${description.hold}`;
  if (node.kind === "layertap") return `Tap: ${description.tap} · Hold: layer ${node.layer}`;
  if (node.kind === "layer") return `${layerActionNames[node.fn]} layer ${node.layer}. ${layerActionHelp[node.fn]}`;
  if (node.kind === "osm") return `Applies ${description.tap.replace("OS ", "")} to the next key you press.`;
  if (node.kind === "raw") return "Custom QMK code, kept exactly as written.";
  return node.mods.length ? `Sends ${description.tap} as one shortcut.` : `Types ${description.tap}.`;
}

function closeButton(onDeselect, label = "Close key editor") {
  const button = element("button", { type: "button", className: "icon-button", ariaLabel: label }, [icon("x")]);
  button.dataset.tip = "Close (Esc)";
  button.addEventListener("click", onDeselect);
  return button;
}

function editorHead(view, code, actions) {
  const description = describeKeycode(code);
  const inherited = view.layer > 0 ? describeKeycode(view.keymap.layers[0][view.selected]).tap : "";
  const meta = element("p", { className: "meta" }, [layerChip(view.layer), element("span", { textContent: `Key #${view.selected} · ${keyPlaceName(view.selected)}` })]);
  const titles = element("div", { className: "head-text" }, [element("h2", { id: "editor-title", textContent: keyTitle(description) }), meta]);
  return [
    element("header", { className: "editor-head" }, [capPreview(description, view.layer), titles, closeButton(actions.onDeselect)]),
    element("p", { className: "behaviour", textContent: behaviourSentence(parseKeycode(code), description, inherited) }),
  ];
}

function renderSelectedKey(slots, view, actions) {
  const code = view.keymap.layers[view.layer][view.selected];
  const node = parseKeycode(code);
  const context = { layerCount: view.keymap.layers.length, customKeycodes: view.keymap.customKeycodes, onGoToLayer: actions.onGoToLayer };
  const emit = (next) => actions.onChange(formatKeycode(next));
  const warnings = keycodeWarnings(node, context.customKeycodes).map((warning) => element("p", { className: "callout warning", role: "note" }, [icon("alert"), element("span", { textContent: warning })]));
  slots.top.replaceChildren(...editorHead(view, code, actions), ...warnings, kindField(node, context.layerCount, emit), ...kindSpecificFields(node, context, emit));
  memory.onPick = (picked) => emit(withTapCode(node, picked));
  memory.onCapture = (picked, mods) => emit(withTapCode(node, picked, mods));
  if (["basic", "modtap", "layertap"].includes(node.kind)) updatePicker(slots.picker, tapOf(node).code, context.customKeycodes);
  else slots.picker.replaceChildren();
  slots.bottom.replaceChildren(quickField(actions.onChange), rawField(code, actions.onChange));
}

function statTile(value, label, kind) {
  return element("div", { className: `stat ${kind}` }, [element("strong", { textContent: String(value) }), element("span", { textContent: label })]);
}

function referenceButton(reference, onSelectKey) {
  const button = element("button", { type: "button", className: "reference" }, [element("span", { className: "dot", style: `--dot: ${layerColor(reference.onLayer)}` }), element("span", { textContent: referenceLabel(reference) }), icon("arrow-right")]);
  button.addEventListener("click", () => onSelectKey(reference.onLayer, reference.index));
  return button;
}

function reachField(view, actions) {
  if (view.layer === 0) return null;
  const references = layerReferences(view.keymap, view.layer);
  if (!references.length) return field("Reached by", [element("p", { className: "callout warning" }, [icon("alert"), element("span", { textContent: "No key leads here yet" })])]);
  return field("Reached by", [element("div", { className: "references" }, references.map((reference) => referenceButton(reference, actions.onSelectKey)))]);
}

function overviewContent(view, actions) {
  const stats = layerStats(view.keymap.layers[view.layer]);
  const title = element("h2", { id: "editor-title", textContent: view.layer === 0 ? "Base layer" : `Layer ${view.layer}` });
  const head = element("header", { className: "editor-head overview" }, [element("div", { className: "head-text" }, [title, element("p", { className: "meta" }, [layerChip(view.layer), element("span", { textContent: `${view.keymap.layers.length} layer${view.keymap.layers.length === 1 ? "" : "s"} in this layout` })])])]);
  const tiles = element("div", { className: "stats" }, [statTile(stats.assigned, "assigned", "assigned"), statTile(stats.transparent, "transparent", "transparent"), statTile(stats.disabled, "blocked", "none")]);
  return [head, tiles, reachField(view, actions)].filter(Boolean);
}

function selectionCaps(view) {
  const shown = view.selection.slice(0, 18).map((index) => {
    const description = describeKeycode(view.keymap.layers[view.layer][index]);
    const cap = element("span", { className: `mini-cap ${description.kind}`, textContent: description.kind === "transparent" ? "▽" : description.tap });
    cap.title = `${keyPlaceName(index)} · #${index}`;
    return cap;
  });
  const more = view.selection.length > shown.length ? element("span", { className: "mini-more", textContent: `+${view.selection.length - shown.length}` }) : null;
  return element("div", { className: "mini-caps", ariaHidden: "true" }, [...shown, more]);
}

function commonCode(view) {
  const codes = new Set(view.selection.map((index) => view.keymap.layers[view.layer][index]));
  return codes.size === 1 ? [...codes][0] : "";
}

function selectionActions(actions) {
  return field("Set all", [
    element("div", { className: "row" }, [
      quickButton("Transparent", "transparent", "Fall through to the layer below (KC_TRANSPARENT).\nShortcut: Delete", () => actions.onChange("KC_TRANSPARENT")),
      quickButton("Block", "ban", "Do nothing on this layer (KC_NO).", () => actions.onChange("KC_NO")),
    ]),
  ]);
}

function renderSelection(slots, view, actions) {
  const count = element("h2", { id: "editor-title", textContent: `${view.selection.length} keys selected` });
  const meta = element("p", { className: "meta" }, [layerChip(view.layer), element("span", { textContent: "Drag one to move the group" })]);
  const head = element("header", { className: "editor-head" }, [element("div", { className: "head-text" }, [count, meta]), closeButton(actions.onDeselect, "Clear selection")]);
  slots.top.replaceChildren(head, selectionCaps(view), selectionActions(actions));
  memory.onPick = (picked) => actions.onChange(picked);
  memory.onCapture = (picked, mods) => actions.onChange(formatKeycode({ kind: "basic", code: picked, mods }));
  updatePicker(slots.picker, commonCode(view), view.keymap.customKeycodes);
  const clear = element("button", { type: "button", className: "quiet clear-selection" }, [icon("x"), "Clear selection"]);
  clear.addEventListener("click", actions.onDeselect);
  slots.bottom.replaceChildren(element("div", { className: "field" }, [clear]));
}

function focusedMarker(container) {
  return container.contains(document.activeElement) ? document.activeElement.dataset?.focus : undefined;
}

function ensureSlots(container) {
  if (!container.querySelector(":scope > .slot")) container.replaceChildren(...["top", "picker", "bottom"].map((name) => element("div", { className: `slot slot-${name}` })));
  const [top, picker, bottom] = container.children;
  return { top, picker, bottom };
}

export function renderEditor(container, view, actions) {
  const marker = focusedMarker(container);
  const slots = ensureSlots(container);
  container.style.setProperty("--layer-color", layerColor(view.layer));
  if (view.selection?.length > 1) renderSelection(slots, view, actions);
  else if (view.selected !== null) renderSelectedKey(slots, view, actions);
  else {
    slots.top.replaceChildren(...overviewContent(view, actions));
    slots.picker.replaceChildren();
    slots.bottom.replaceChildren();
  }
  if (marker && !container.contains(document.activeElement)) container.querySelector(`[data-focus="${CSS.escape(marker)}"]`)?.focus({ preventScroll: true });
}

export function focusEditor(container) {
  (container.querySelector('[data-focus="search"]') ?? container.querySelector('[data-focus="kind"]'))?.focus();
}
