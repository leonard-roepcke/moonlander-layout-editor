import { describeKeycode, formatKeycode, isValidKeycodeText, keycodeWarnings, layerFunctions, layerVerbs, parseKeycode } from "./keycode.js";
import { basicLabel, canonicalCode, keyGroups, modifierNames, searchText as keySearchText } from "./keycodes.js";
import { fingerOfKey } from "./geometry.js";

const kindLabels = {
  basic: "Key",
  modtap: "Tap key / hold modifier",
  layertap: "Tap key / hold layer",
  layer: "Layer switch",
  osm: "One-shot modifier",
  raw: "Custom code",
};

let searchText = "";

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

function withTapCode(node, code) {
  if (node.kind === "modtap" || node.kind === "layertap") return { ...node, tap: { kind: "basic", code, mods: [] } };
  if (node.kind === "basic") return { ...node, code };
  return { kind: "basic", code, mods: [] };
}

function element(tag, properties = {}, children = []) {
  const created = Object.assign(document.createElement(tag), properties);
  created.append(...children);
  return created;
}

function field(title, ...children) {
  return element("div", { className: "field" }, [element("label", { className: "title", textContent: title }), ...children]);
}

function modsField(title, mods, onToggle) {
  const boxes = modifierNames.map((mod) => {
    const box = element("input", { type: "checkbox", checked: mods.includes(mod) });
    box.dataset.mod = mod;
    box.addEventListener("change", () => onToggle(mod, box.checked));
    return element("label", {}, [box, mod]);
  });
  return field(title, element("div", { className: "row mods" }, boxes), element("div", { className: "small", textContent: "QMK cannot mix left and right modifiers in one key; picking one side clears the other." }));
}

function layerSelect(current, layerCount, onPick) {
  const select = element("select", {}, Array.from({ length: layerCount }, (_, i) => element("option", { value: String(i), textContent: `Layer ${i}`, selected: i === current })));
  select.addEventListener("change", () => onPick(Number(select.value)));
  return select;
}

function toggled(mods, mod, on) {
  const without = mods.filter((existing) => existing !== mod);
  const sameSide = without.filter((existing) => existing[0] === mod[0]);
  return on ? modifierNames.filter((name) => [...sameSide, mod].includes(name)) : without;
}

function pickerGroups(customKeycodes) {
  const macros = customKeycodes.filter((code) => code.startsWith("ST_MACRO_") || !code.startsWith("RGB_")).map((code) => [code, basicLabel(code)]);
  return macros.length ? [...keyGroups, { name: "Custom (from keymap.c)", keys: macros }] : keyGroups;
}

function picker(currentCode, customKeycodes, onPick) {
  const search = element("input", { type: "search", placeholder: "Search keys (e.g. enter, f5, vol)…", value: searchText });
  const list = element("div", { className: "picker" });
  const fill = () => {
    const query = search.value.trim().toLowerCase();
    searchText = search.value;
    const sections = pickerGroups(customKeycodes).map((group) => {
      const keys = group.keys.filter(([code, label]) => !query || keySearchText(code, label).includes(query));
      if (!keys.length) return null;
      const buttons = keys.map(([code, label]) => {
        const button = element("button", { textContent: label, title: code, className: canonicalCode(currentCode) === code ? "current" : "" });
        button.addEventListener("click", () => onPick(code));
        return button;
      });
      return element("section", {}, [element("h3", { textContent: group.name }), element("div", { className: "grid" }, buttons)]);
    });
    const found = sections.filter(Boolean);
    list.replaceChildren(...(found.length ? found : [element("p", { className: "small", textContent: "No matching keys. You can still type any QMK keycode into the field above." })]));
  };
  search.addEventListener("input", fill);
  fill();
  return field("Key", search, list);
}

function kindField(node, layerCount, emit) {
  const select = element("select", {}, Object.entries(kindLabels).map(([kind, label]) => element("option", { value: kind, textContent: label, selected: node.kind === kind })));
  select.addEventListener("change", () => emit(convert(node, select.value, layerCount)));
  return field("Type", select);
}

function rawField(text, onCommit) {
  const input = element("input", { type: "text", value: text, spellcheck: false });
  const error = element("div", { className: "small error-text" });
  input.addEventListener("change", () => {
    const value = input.value.trim();
    if (isValidKeycodeText(value)) return onCommit(value);
    error.textContent = "Not a single keycode: use letters, digits, _, ( ), | and commas inside parentheses only.";
    input.classList.add("invalid");
  });
  return field("QMK keycode (edit directly, Enter to apply)", input, error);
}

function kindSpecificFields(node, context, emit) {
  const fields = [];
  if (node.kind === "basic") fields.push(modsField("Modifiers sent with the key", node.mods, (mod, on) => emit({ ...node, mods: toggled(node.mods, mod, on) })));
  if (node.kind === "modtap") fields.push(modsField("Hold = modifiers", node.mods, (mod, on) => emit({ ...node, mods: toggled(node.mods, mod, on).length ? toggled(node.mods, mod, on) : node.mods })));
  if (node.kind === "osm") fields.push(modsField("One-shot modifiers", node.mods, (mod, on) => emit({ ...node, mods: toggled(node.mods, mod, on).length ? toggled(node.mods, mod, on) : node.mods })));
  if (node.kind === "layertap") fields.push(field("Hold = layer", layerSelect(node.layer, context.layerCount, (layer) => emit({ ...node, layer }))));
  if (node.kind === "layer") {
    const fnSelect = element("select", {}, layerFunctions.map((fn) => element("option", { value: fn, textContent: `${fn} – ${layerVerbs[fn]}`, selected: node.fn === fn })));
    fnSelect.addEventListener("change", () => emit({ ...node, fn: fnSelect.value }));
    fields.push(field("Action", element("div", { className: "row" }, [fnSelect, layerSelect(node.layer, context.layerCount, (layer) => emit({ ...node, layer }))])));
  }
  if (["basic", "modtap", "layertap"].includes(node.kind)) fields.push(picker(tapOf(node).code, context.customKeycodes, (code) => emit(withTapCode(node, code))));
  return fields;
}

function quickButtons(onSet) {
  const make = (label, code) => {
    const button = element("button", { textContent: label });
    button.addEventListener("click", () => onSet(code));
    return button;
  };
  return field("Quick", element("div", { className: "row" }, [make("▽ Transparent", "KC_TRANSPARENT"), make("✕ None", "KC_NO")]));
}

export function renderEditor(container, view, onChange) {
  if (view.selected === null) {
    container.replaceChildren(element("h2", { textContent: "Key editor" }), element("p", { className: "empty", textContent: "Select a key on the keyboard." }));
    return;
  }
  const code = view.keymap.layers[view.layer][view.selected];
  const node = parseKeycode(code);
  const context = { layerCount: view.keymap.layers.length, customKeycodes: view.keymap.customKeycodes };
  const emit = (next) => onChange(formatKeycode(next));
  const description = describeKeycode(code);
  container.replaceChildren(
    element("h2", { textContent: `Layer ${view.layer} · key #${view.selected} · ${fingerOfKey[view.selected]}` }),
    element("p", { className: "small", textContent: description.hold ? `Tap: ${description.tap} · Hold: ${description.hold}` : description.tap }),
    rawField(code, (text) => onChange(text)),
    ...keycodeWarnings(node, context.customKeycodes).map((warning) => element("p", { className: "small warning-text", textContent: warning })),
    kindField(node, context.layerCount, emit),
    ...kindSpecificFields(node, context, emit),
    quickButtons((next) => onChange(next)),
  );
}
