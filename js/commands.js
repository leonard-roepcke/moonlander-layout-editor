import { describeCached as describeKeycode } from "./describe.js";
import { keyGroups, searchText } from "./keycodes.js";
import { keyPlaceName } from "./geometry.js";
import { layerColor } from "./board.js";
import { layerReferences, referenceLabel } from "./layer-info.js";
import { layerPresets } from "./presets.js";

function fileCommands(state, actions) {
  return [
    { group: "File", title: "New layout", icon: "file-plus", keywords: "fresh empty start qwertz create", run: actions.newLayout, featured: true },
    { group: "File", title: "Open folder (live sync)", icon: "folder", keywords: "sync disk directory", run: actions.openFolder, featured: true, hidden: !actions.folderSyncSupported },
    { group: "File", title: "Open file…", icon: "file", keywords: "zip keymap.c import load", run: actions.openFile, featured: true },
    { group: "File", title: "Load demo layout", icon: "sparkles", keywords: "example sample try", run: actions.loadDemo, featured: !state.keymap },
    { group: "File", title: "Download keymap.c", icon: "download", keywords: "export save", run: actions.downloadC, featured: true, hidden: !state.keymap },
    { group: "File", title: "Download source zip", icon: "download", keywords: "export save archive", run: actions.downloadZip, hidden: !state.keymap },
  ];
}

function editCommands(state, actions) {
  if (!state.keymap) return [];
  return [
    { group: "Edit", title: "Undo", icon: "undo", shortcut: ["Ctrl", "Z"], run: actions.undo, hidden: !state.history.length, featured: true },
    { group: "Edit", title: "Redo", icon: "redo", shortcut: ["Ctrl", "⇧", "Z"], run: actions.redo, hidden: !state.future.length },
    ...layerPresets.map((preset) => ({ group: "Edit", title: `Add layer: ${preset.title}`, hint: preset.hint, icon: "plus", keywords: "new layer preset", run: () => actions.addLayer(preset.id) })),
    { group: "Edit", title: "Select all keys", icon: "keyboard", shortcut: ["Ctrl", "A"], keywords: "selection everything", run: actions.selectAll },
    { group: "Edit", title: `Delete layer ${state.layer}`, icon: "trash", keywords: "remove delete layer current", hint: "Asks first and lists keys that lead to it", run: () => actions.deleteLayer(state.layer), hidden: state.keymap.layers.length <= 1 },
  ];
}

function viewCommands(state, actions) {
  return [
    { group: "View", title: state.mode === "colors" ? "Edit keys" : "Paint key colors", icon: state.mode === "colors" ? "keyboard" : "palette", keywords: "colors lights led rgb mode paint", shortcut: ["C"], run: actions.toggleMode, hidden: !state.keymap, featured: true },
    { group: "Keyboard", title: "Lighting…", icon: "sun", keywords: "rgb effect ripple brightness led timeout", run: actions.showLighting, hidden: !state.keymap },
    { group: "View", title: "Toggle light / dark theme", icon: "contrast", keywords: "appearance mode colors", run: actions.toggleTheme, featured: true },
    { group: "Help", title: "Keyboard shortcuts & about", icon: "help", keywords: "help keys ?", shortcut: ["?"], run: actions.showHelp, featured: true },
    { group: "Keyboard", title: "Flash keyboard", icon: "zap", keywords: "firmware usb bin keymapp", run: actions.showFlash },
  ];
}

function layerHint(keymap, layer) {
  if (layer === 0) return "Base layer";
  const references = layerReferences(keymap, layer);
  return references.length ? referenceLabel(references[0]) : "No key leads here yet";
}

function layerCommands(state, actions) {
  if (!state.keymap) return [];
  return state.keymap.layers.map((keys, layer) => ({
    group: "Layers",
    title: `Go to layer ${layer}`,
    hint: layerHint(state.keymap, layer),
    color: layerColor(layer),
    shortcut: layer < 8 ? [String(layer)] : undefined,
    run: () => actions.switchLayer(layer),
    featured: true,
    weight: 5,
  }));
}

function keyTitle(description) {
  return description.hold ? `${description.tap} / ${description.hold}` : description.tap;
}

function keyCommands(state, actions) {
  if (!state.keymap) return [];
  return state.keymap.layers.flatMap((keys, layer) =>
    keys.flatMap((code, index) => {
      const description = describeKeycode(code);
      if (description.kind === "transparent" || description.kind === "none") return [];
      return [{ group: "Keys", title: keyTitle(description), hint: `Layer ${layer} · ${keyPlaceName(index)} · #${index}`, keywords: `${code} key${index}`, color: layerColor(layer), run: () => actions.selectKey(layer, index), weight: 2 }];
    }),
  );
}

function assignCommands(state, actions) {
  if (!state.keymap || state.selected === null) return [];
  return keyGroups.flatMap((group) => group.keys.map(([code, label]) => ({ group: "Assign", title: `Assign ${label}`, hint: `${code} → selected key`, keywords: searchText(code, label), icon: "keyboard", run: () => actions.assign(code), weight: -5 })));
}

export function buildCommands(state, actions) {
  return [...layerCommands(state, actions), ...fileCommands(state, actions), ...editCommands(state, actions), ...viewCommands(state, actions), ...keyCommands(state, actions), ...assignCommands(state, actions)].filter((command) => !command.hidden);
}
