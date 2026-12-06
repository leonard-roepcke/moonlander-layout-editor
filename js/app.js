import { focusKey, layerColor, paintRipple, previewLeds, renderBoard } from "./board.js";
import { allLayerKeyColors, clearedColors, filledColors, hsvToHex, isOff, layerColorCases, layerKeyColors, litCount, withKeymapLayerColors } from "./colors.js";
import { currentPaintColor, pickColorFromKey, renderColorsPanel } from "./colors-panel.js";
import { lightingSettings, parseKeymapLighting, withKeymapLighting, withLightingConfig } from "./lighting.js";
import { createLightingDialog } from "./lighting-dialog.js";
import { createRipplePlayer } from "./lighting-preview.js";
import { createFlashDialog } from "./flash-dialog.js";
import { createAutoBuilder } from "./autobuild.js";
import { focusEditor, renderEditor } from "./editor-panel.js";
import { KEY_COUNT, MAX_LAYERS, parseKeymap, serializeKeymap, withKey, withoutLayer, withSwappedKeys } from "./keymap.js";
import { keyCenter, layouts } from "./geometry.js";
import { freshLayout, presetKeys, withNeededIncludes, withPresetLayer } from "./presets.js";
import { applyMoves, groupMoves, mergedSelection, toggledSelection } from "./selection.js";
import { askToConfirm } from "./confirm.js";
import { connectFolder, folderSyncSupported, hasPermission, rememberFolder, rememberedFolder, requestPermission } from "./sync.js";
import { readZip, writeZip } from "./zip.js";
import { confirmLayerDeletion, renderLayers } from "./layers-panel.js";
import { attachPopover } from "./popover.js";
import { buildCommands } from "./commands.js";
import { openPalette } from "./palette.js";
import { installTheme, toggleTheme } from "./theme.js";
import { element, icon, installTooltips, toast as showToast } from "./ui.js";
import { renderHero } from "./welcome.js";

const byId = (id) => document.getElementById(id);
const state = { keymap: null, mode: "keys", eyedropper: false, layer: 0, selected: null, selection: [], cursor: 0, history: [], future: [], connection: null, origin: null, flashKeys: new Set(), changedLayers: new Set(), diskText: "", expectedDisk: "" };
const historyLimit = 200;

function clearError() {
  byId("status").replaceChildren();
  byId("status").classList.remove("error");
}

function showError(html) {
  const dismiss = element("button", { type: "button", className: "icon-button status-dismiss", ariaLabel: "Dismiss" }, [icon("x")]);
  dismiss.addEventListener("click", clearError);
  byId("status").replaceChildren(icon("alert"), element("span", { className: "status-text", innerHTML: html }), dismiss);
  byId("status").classList.add("error");
}

function escapeHtml(text) {
  return text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
}

function toast(text, tone = "warning") {
  showToast(text, tone);
}

function renderSync(detail = "") {
  const sync = byId("sync");
  sync.hidden = !state.connection;
  if (!state.connection) return sync.classList.remove("live");
  sync.classList.add("live");
  sync.textContent = state.connection.folderName;
  sync.dataset.tip = `Live sync with ${state.connection.folderName}/${state.connection.path}\nEdits save instantly; changes on disk appear here.${detail ? `\n${detail}` : ""}`;
}

function renderChrome() {
  byId("welcome").hidden = true;
  byId("workspace").hidden = false;
  byId("undo").disabled = state.history.length === 0;
  byId("redo").disabled = state.future.length === 0;
  byId("download-c").disabled = false;
  byId("open-lighting").disabled = false;
  byId("download-zip").disabled = false;
  document.documentElement.style.setProperty("--layer-color", layerColor(state.layer));
  byId("board-layer-name").textContent = `Layer ${state.layer}`;
  byId("board-layer-sub").hidden = state.layer !== 0;
  document.querySelectorAll("#mode-toggle [data-mode]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.mode === state.mode)));
  document.body.dataset.mode = state.mode;
  document.body.dataset.eyedropper = String(state.eyedropper);
}

function currentColors() {
  return layerKeyColors(state.keymap.source, state.layer);
}

function colorsView(colors) {
  const { keymap, layer, selection, selected, eyedropper } = state;
  return { keymap, layer, selection, selected, eyedropper, colors, allColors: allLayerKeyColors(keymap.source, keymap.layers.length), lighting: keymapLighting() };
}

function colorActions() {
  return {
    onColors: paintColors,
    onPreview: (indices, color) => previewLeds(byId("board"), indices, color),
    onEyedropper: (active) => ((state.eyedropper = active), render()),
    onOpenLighting: showLighting,
    onDeselect: deselect,
    onRefresh: render,
    onNotice: (text) => toast(text, "info"),
  };
}

function renderSidePanel(colors) {
  if (state.mode === "colors") return renderColorsPanel(byId("editor"), colorsView(colors), colorActions());
  renderEditor(byId("editor"), state, { onChange: setSelectedKey, onDeselect: deselect, onGoToLayer: switchLayer, onSelectKey: jumpToKey });
}

function render() {
  if (!state.keymap) return;
  renderChrome();
  renderLayers(byId("layers"), state, { onSwitch: switchLayer, onAdd: addLayer, onDelete: deleteLayer, onHighlight: highlightLayer });
  const colors = state.mode === "colors" ? currentColors() : null;
  renderBoard(byId("board"), { ...state, colors }, { onSelect: boardSelect, onSelectArea: selectArea, onSwap: swapKeys, onNavigate: navigateTo, onActivate: boardActivate });
  renderSidePanel(colors);
  state.flashKeys = new Set();
  scheduleBuild();
}

function highlightLayer(layer) {
  if (layer === null) delete byId("board").dataset.highlight;
  else byId("board").dataset.highlight = String(layer);
}

function switchLayer(index) {
  state.layer = index;
  state.selection = [];
  state.changedLayers.delete(index);
  render();
}

function withCopiedColors(keymap, from, to) {
  const colors = layerKeyColors(keymap.source, from);
  if (!litCount(colors)) return keymap;
  try {
    return withKeymapLayerColors(keymap, to, colors);
  } catch {
    return keymap;
  }
}

function addLayer(preset = "transparent") {
  if (state.keymap.layers.length >= MAX_LAYERS) return toast(`A layout can have at most ${MAX_LAYERS} layers here`, "info");
  state.selection = [];
  state.selected = null;
  const added = withPresetLayer(state.keymap, presetKeys(preset, state.keymap.layers[state.layer]));
  const index = state.keymap.layers.length;
  commit(preset === "copy" ? withCopiedColors(added, state.layer, index) : added, index);
}

function paintColors(colors, indices = []) {
  let next;
  try {
    next = withKeymapLayerColors(state.keymap, state.layer, colors);
  } catch (error) {
    return toast(error.message, "warning");
  }
  if (next === state.keymap) return render();
  state.flashKeys = new Set(indices.length <= 12 ? indices : []);
  commit(next);
}

function pickFromKey(index) {
  const color = currentColors()[index];
  pickColorFromKey(color);
  state.eyedropper = false;
  toast(isOff(color) ? "That key has no color" : `Picked ${hsvToHex(color)}`, "info");
  render();
}

function paintKey(index) {
  state.selection = [];
  state.selected = index;
  state.cursor = index;
  paintColors(filledColors(currentColors(), [index], currentPaintColor()), [index]);
}

function boardSelect(index, additive = false) {
  if (state.mode !== "colors") return selectKey(index, additive);
  ripplePlayer.hit(index);
  if (state.eyedropper) return pickFromKey(index);
  if (additive) return selectKey(index, true);
  paintKey(index);
}

function boardActivate(index) {
  if (state.mode === "colors") return boardSelect(index);
  activateKey(index);
}

function setMode(mode) {
  if (!state.keymap || state.mode === mode) return;
  state.mode = mode;
  state.eyedropper = false;
  render();
}

function toggleMode() {
  setMode(state.mode === "colors" ? "keys" : "colors");
}

let cachedLighting = { source: null, settings: null };

function keymapLighting() {
  if (cachedLighting.source !== state.keymap.source) cachedLighting = { source: state.keymap.source, settings: parseKeymapLighting(state.keymap.source) };
  return cachedLighting.settings;
}

const ripplePlayer = createRipplePlayer({ getRipple: () => keymapLighting().ripple, getLayerColors: currentColors, paint: (entries) => paintRipple(byId("board"), entries) });

function navigateTo(index) {
  state.selection = [];
  state.selected = index;
  state.cursor = index;
  render();
  focusKey(byId("board"), index);
}

function activateKey(index) {
  state.selection = [];
  state.selected = index;
  state.cursor = index;
  render();
  focusEditor(byId("editor"));
}

function jumpToKey(layer, index) {
  state.layer = layer;
  state.changedLayers.delete(layer);
  navigateTo(index);
}

function deselect() {
  if (state.selection.length) return applySelection([], state.cursor);
  if (state.selected === null) return;
  const index = state.selected;
  state.selected = null;
  state.cursor = index;
  render();
  focusKey(byId("board"), index);
}

function layerAfterDeletion(current, removed, remaining) {
  if (current > removed) return current - 1;
  return Math.min(current, remaining - 1);
}

function deleteLayer(layer) {
  const next = withoutLayer(state.keymap, layer);
  if (next === state.keymap) return;
  state.selected = null;
  commit(next, layerAfterDeletion(state.layer, layer, next.layers.length));
  toast(`Deleted layer ${layer} · Ctrl+Z brings it back`, "info");
}

function currentSelection() {
  if (state.selection.length) return state.selection;
  return state.selected === null ? [] : [state.selected];
}

function applySelection(indices, cursor) {
  state.selection = indices.length > 1 ? indices : [];
  state.selected = indices.length === 1 ? indices[0] : null;
  state.cursor = cursor;
  render();
}

function selectKey(index, additive = false) {
  if (additive) return applySelection(toggledSelection(currentSelection(), index), index);
  state.selection = [];
  state.selected = state.selected === index ? null : index;
  state.cursor = index;
  render();
}

function selectArea(indices, additive) {
  const base = additive ? currentSelection() : [];
  if (!indices.length && additive) return;
  applySelection(mergedSelection(base, indices), indices[0] ?? state.cursor);
}

function selectAll() {
  applySelection([...Array(KEY_COUNT).keys()], state.cursor);
}

function mergedOnto(diskKeymap, base, edited) {
  if (base.layers.length !== edited.layers.length || base.layers.length !== diskKeymap.layers.length) return null;
  return changedKeys(base, edited).reduce((merged, change) => withKey(merged, change.layer, change.index, edited.layers[change.layer][change.index]), diskKeymap);
}

async function resolveConflict(diskText, base) {
  state.diskText = diskText;
  state.expectedDisk = diskText;
  let diskKeymap;
  try {
    diskKeymap = parseKeymap(diskText);
  } catch (error) {
    showError(`keymap.c on disk is not readable (${escapeHtml(error.message)}); your edit is kept here and will be saved with the next change`);
    return;
  }
  const merged = mergedOnto(diskKeymap, base, state.keymap);
  if (!merged) {
    applyExternalChange(diskText);
    toast("keymap.c changed on disk at the same time as your edit; your edit was dropped, the file version is shown");
    return;
  }
  state.keymap = merged;
  render();
  await persist(diskKeymap);
  toast("keymap.c changed on disk at the same time; both changes were kept", "success");
}

async function persist(base) {
  const text = serializeKeymap(state.keymap);
  if (!state.connection) {
    localStorage.setItem("lastKeymap", text);
    return;
  }
  try {
    const expected = state.expectedDisk;
    state.expectedDisk = text;
    const result = await state.connection.write(text, expected);
    if (result?.conflict !== undefined) return resolveConflict(result.conflict, base);
    state.diskText = text;
    renderSync(`Saved ${new Date().toLocaleTimeString()}`);
  } catch (error) {
    showError(`Could not write keymap.c: ${escapeHtml(error.message)}`);
  }
}

function commit(edited, layer = state.layer) {
  if (edited === state.keymap) return;
  const keymap = withNeededIncludes(edited);
  state.history = [...state.history.slice(-historyLimit), { before: state.keymap, after: keymap }];
  state.future = [];
  const base = state.keymap;
  state.keymap = keymap;
  state.layer = layer;
  render();
  persist(base);
}

function withLayerKeys(keymap, layer, keys) {
  return { ...keymap, layers: keymap.layers.map((existing, index) => (index === layer ? keys : existing)) };
}

function setSelectedKeys(keycode) {
  const keys = state.keymap.layers[state.layer];
  if (state.selection.every((index) => keys[index] === keycode)) return render();
  state.flashKeys = new Set(state.selection);
  commit(withLayerKeys(state.keymap, state.layer, keys.map((code, index) => (state.selection.includes(index) ? keycode : code))));
}

function setSelectedKey(keycode) {
  if (state.selection.length) return setSelectedKeys(keycode);
  if (state.keymap.layers[state.layer][state.selected] === keycode) return render();
  commit(withKey(state.keymap, state.layer, state.selected, keycode));
}

const keyCenters = layouts.split.keys.map(keyCenter);

function moveGroup(from, to) {
  const result = groupMoves(keyCenters, state.selection, from, to);
  if (result.error) return toast(`Can't move the selection there: ${result.error.toLowerCase()}`, "warning");
  state.flashKeys = new Set(result.moves.map((move) => move.to));
  state.selection = [...result.targets].sort((first, second) => first - second);
  commit(withLayerKeys(state.keymap, state.layer, applyMoves(state.keymap.layers[state.layer], result.moves)));
}

function swapKeys(from, to) {
  if (state.selection.includes(from)) return moveGroup(from, to);
  state.selection = [];
  state.flashKeys = new Set([from, to]);
  commit(withSwappedKeys(state.keymap, state.layer, from, to));
  state.selected = to;
  state.cursor = to;
  render();
}

function travel(from, to) {
  if (!state[from].length) return;
  const entry = state[from].at(-1);
  const [source, target] = from === "history" ? [entry.after, entry.before] : [entry.before, entry.after];
  const base = state.keymap;
  const next = state.keymap === source ? target : mergedOnto(state.keymap, source, target) ?? target;
  const changes = changedKeys(base, next);
  state[from] = state[from].slice(0, -1);
  state[to] = [...state[to], entry];
  state.keymap = next;
  if (changes.length && !changes.some((change) => change.layer === state.layer)) state.layer = changes[0].layer;
  state.layer = Math.min(state.layer, next.layers.length - 1);
  state.flashKeys = new Set(changes.filter((change) => change.layer === state.layer).map((change) => change.index));
  render();
  persist(base);
}

function changedKeys(previous, next) {
  const changes = [];
  next.layers.forEach((keys, layer) => keys.forEach((key, index) => key !== previous.layers[layer]?.[index] && changes.push({ layer, index })));
  return changes;
}

function loadKeymap(text, origin) {
  state.keymap = parseKeymap(text);
  state.origin = origin;
  state.history = [];
  state.future = [];
  state.layer = 0;
  state.selected = null;
  state.selection = [];
  state.cursor = 0;
  state.changedLayers = new Set();
  state.diskText = text;
  state.expectedDisk = text;
  clearError();
  renderSync();
  if (!state.connection) localStorage.setItem("lastKeymap", text);
  render();
}

function applyExternalChange(text, error) {
  if (error) return showError(`Lost access to keymap.c: ${escapeHtml(error.message)}`);
  let next;
  try {
    next = parseKeymap(text);
  } catch (parseError) {
    return showError(`keymap.c changed on disk but could not be read: ${escapeHtml(parseError.message)} (waiting for a valid version)`);
  }
  next = keepLocalEdits(next);
  state.diskText = text;
  state.expectedDisk = text;
  const changes = changedKeys(state.keymap, next);
  const layerDelta = next.layers.length - state.keymap.layers.length;
  state.keymap = next;
  state.layer = Math.min(state.layer, next.layers.length - 1);
  state.flashKeys = new Set(changes.filter((change) => change.layer === state.layer).map((change) => change.index));
  changes.filter((change) => change.layer !== state.layer).forEach((change) => state.changedLayers.add(change.layer));
  clearError();
  renderSync(`Reloaded from disk ${new Date().toLocaleTimeString()}`);
  toast(externalSummary(changes, layerDelta), "info");
  render();
}

function keepLocalEdits(diskKeymap) {
  try {
    return mergedOnto(diskKeymap, parseKeymap(state.diskText), state.keymap) ?? diskKeymap;
  } catch {
    return diskKeymap;
  }
}

function externalSummary(changes, layerDelta) {
  if (layerDelta) return `keymap.c changed on disk: ${Math.abs(layerDelta)} layer${Math.abs(layerDelta) === 1 ? "" : "s"} ${layerDelta > 0 ? "added" : "removed"}`;
  if (!changes.length) return "keymap.c changed on disk";
  const layers = [...new Set(changes.map((change) => change.layer))].map((layer) => `L${layer}`).join(", ");
  return `keymap.c changed on disk: ${changes.length} key${changes.length === 1 ? "" : "s"} updated (${layers})`;
}

async function attachFolder(directory) {
  state.connection?.stop();
  state.connection = null;
  const connection = await connectFolder(directory, (text, error) => applyExternalChange(text, error));
  state.connection = connection;
  await rememberFolder(directory);
  byId("reconnect").hidden = true;
  loadKeymap(connection.initialText, { kind: "folder", name: directory.name });
}

async function openFolder() {
  try {
    await attachFolder(await window.showDirectoryPicker({ mode: "readwrite", id: "moonlander-layout" }));
  } catch (error) {
    if (error.name !== "AbortError") showError(escapeHtml(error.message));
  }
}

async function openFile(file) {
  state.connection?.stop();
  state.connection = null;
  try {
    if (!file.name.endsWith(".zip")) return loadKeymap(await file.text(), { kind: "file", name: file.name, files: new Map() });
    const files = await readZip(await file.arrayBuffer());
    const keymapPath = [...files.keys()].find((path) => path.endsWith("keymap.c"));
    if (!keymapPath) throw new Error("The zip contains no keymap.c");
    loadKeymap(new TextDecoder().decode(files.get(keymapPath)), { kind: "file", name: file.name, files, keymapPath });
  } catch (error) {
    showError(`Could not open ${escapeHtml(file.name)}: ${escapeHtml(error.message)}`);
  }
}

function newLayoutQuestion() {
  if (state.connection) return { title: "Replace keymap.c with a new layout?", text: `The live folder ${state.connection.folderName} gets a fresh QWERTZ layout with one layer. Ctrl+Z brings your current layout back.`, confirmLabel: "Replace with new layout", alternativeLabel: "Download current first" };
  return { title: "Start a new layout?", text: "You get a fresh QWERTZ layout with one layer. Ctrl+Z brings your current layout back.", confirmLabel: "Start new layout", alternativeLabel: "Download current first" };
}

async function newLayout() {
  const template = parseKeymap(await (await fetch("demo/keymap.c")).text());
  const fresh = freshLayout(template);
  if (!state.keymap) return loadKeymap(serializeKeymap(fresh), { kind: "new", name: "new layout", files: new Map() });
  const choice = await askToConfirm({ ...newLayoutQuestion(), iconName: "file-plus" });
  if (choice === "cancel") return;
  if (choice === "alternative") downloadKeymap();
  state.selected = null;
  state.selection = [];
  commit(fresh, 0);
  toast("New layout · Ctrl+Z brings the previous one back", "success");
}

async function loadDemo() {
  state.connection?.stop();
  state.connection = null;
  const response = await fetch("demo/keymap.c");
  loadKeymap(await response.text(), { kind: "demo", name: "demo/keymap.c", files: new Map() });
}

function download(blob, name) {
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  toast(`Downloaded ${name}`, "success");
}

function downloadKeymap() {
  download(new Blob([serializeKeymap(state.keymap)], { type: "text/x-c" }), "keymap.c");
}

async function sourceFiles() {
  const keymapText = serializeKeymap(state.keymap);
  if (state.connection) {
    const siblings = await state.connection.siblingFiles();
    siblings.set("keymap.c", keymapText);
    return siblings;
  }
  const files = new Map([...(state.origin.files ?? new Map())].filter(([path]) => /\.(c|h|mk|json|md)$/.test(path) && !path.endsWith("build.log")));
  files.set(state.origin.keymapPath ?? "keymap.c", keymapText);
  return files;
}

async function downloadZip() {
  const files = await sourceFiles();
  download(writeZip(new Map([...files].map(([path, content]) => [path, typeof content === "string" ? content : new Uint8Array(content)]))), "moonlander_source.zip");
}

async function offerReconnect() {
  const folder = await rememberedFolder();
  if (!folder) return false;
  if (await hasPermission(folder)) return attachFolder(folder).catch((error) => showError(escapeHtml(error.message)));
  byId("reconnect-name").textContent = folder.name;
  byId("reconnect").hidden = false;
  byId("reconnect-button").onclick = async () => (await requestPermission(folder)) && attachFolder(folder).catch((error) => showError(escapeHtml(error.message)));
}

function paletteActions() {
  return {
    folderSyncSupported,
    openFolder,
    openFile: () => byId("file-input").click(),
    loadDemo,
    downloadC: downloadKeymap,
    downloadZip,
    undo: () => travel("history", "future"),
    redo: () => travel("future", "history"),
    addLayer,
    newLayout,
    selectAll,
    deleteLayer: confirmLayerDeletion,
    toggleTheme: () => toast(`${toggleTheme() === "light" ? "Light" : "Dark"} theme`, "info"),
    showHelp,
    showFlash,
    showLighting,
    toggleMode,
    switchLayer,
    selectKey: jumpToKey,
    assign: setSelectedKey,
  };
}

function showPalette() {
  if (byId("palette").open) return;
  openPalette(byId("palette"), buildCommands(state, paletteActions()));
}

let flashDialog = null;
const autoBuilder = createAutoBuilder(buildFiles);
let lastBuiltKeymap = null;

function scheduleBuild() {
  if (!state.keymap || state.keymap === lastBuiltKeymap) return;
  lastBuiltKeymap = state.keymap;
  autoBuilder.schedule();
}

function showBuildStatus(status) {
  const button = byId("open-flash");
  button.dataset.build = status.state;
  const tips = { idle: "Compile and flash your layout", building: "Building your layout…", ready: "Firmware is up to date: flashing takes seconds", error: `Your layout does not compile: ${status.error}`, offline: "Build helper not running: click to see how to start it" };
  button.dataset.tip = tips[status.state] ?? tips.idle;
}

async function buildFiles() {
  if (!state.keymap) throw new Error("Open your layout first.");
  const textDecoder = new TextDecoder();
  const files = await sourceFiles();
  const named = [...files].map(([path, content]) => [path.split("/").at(-1), typeof content === "string" ? content : textDecoder.decode(content)]);
  return Object.fromEntries(named.filter(([name]) => ["keymap.c", "config.h", "rules.mk", "keymap.json"].includes(name)));
}

function showFlash() {
  flashDialog ??= createFlashDialog({ dialog: byId("flash"), body: byId("flash-body"), builder: autoBuilder, getKeymap: () => state.keymap });
  flashDialog.open();
}

function siblingPath(name) {
  return state.origin?.keymapPath ? state.origin.keymapPath.replace(/keymap\.c$/, name) : name;
}

async function readConfig() {
  if (state.connection) return { path: "config.h", text: (await state.connection.readSibling("config.h")) ?? "" };
  const files = state.origin?.files ?? new Map();
  const path = [...files.keys()].find((name) => name.split("/").at(-1) === "config.h") ?? siblingPath("config.h");
  const content = files.get(path) ?? "";
  return { path, text: typeof content === "string" ? content : new TextDecoder().decode(content) };
}

async function writeConfig(config, text) {
  if (text === config.text) return;
  if (!state.connection) {
    state.origin.files ??= new Map();
    state.origin.files.set(config.path, text);
    return;
  }
  const result = await state.connection.writeSibling("config.h", text, config.text);
  if (result?.conflict !== undefined) throw new Error("config.h changed on disk while the lighting dialog was open. Open Lighting again to see the new values.");
}

async function saveLighting(settings) {
  let source;
  try {
    source = withKeymapLighting(state.keymap.source, settings);
    const config = await readConfig();
    await writeConfig(config, withLightingConfig(config.text, settings));
  } catch (error) {
    toast(error.message, "warning");
    return false;
  }
  if (source !== state.keymap.source) commit({ ...state.keymap, source });
  else render();
  autoBuilder.schedule();
  toast("Lighting saved · firmware rebuilds in the background", "success");
  return true;
}

let lightingDialog = null;

function showLighting() {
  if (!state.keymap) return;
  lightingDialog ??= createLightingDialog({
    dialog: byId("lighting"),
    getPreview: () => ({ layerColors: currentColors(), layerHasCase: layerColorCases(state.keymap.source).includes(state.layer) }),
    loadSettings: async () => lightingSettings((await readConfig()).text, state.keymap.source),
    save: saveLighting,
  });
  lightingDialog.open();
}

function showHelp() {
  if (!byId("help").open) byId("help").showModal();
}

function isTyping(target) {
  return target.matches("input, select, textarea") && !target.matches('input[type="checkbox"]');
}

function handleEscape(event) {
  if (byId("editor").contains(event.target) && state.selected !== null) return focusKey(byId("board"), state.selected);
  if (state.selected !== null || state.selection.length) deselect();
}

function clearSelectedKey(event) {
  if (!currentSelection().length || !state.keymap) return;
  event.preventDefault();
  if (state.mode === "colors") return paintColors(clearedColors(currentColors(), currentSelection()), currentSelection());
  setSelectedKey("KC_TRANSPARENT");
}

function handleGlobalKeys(event, key) {
  if ((event.ctrlKey || event.metaKey) && key === "k") {
    event.preventDefault();
    showPalette();
    return true;
  }
  if (event.key === "Escape") {
    if (!document.querySelector(":popover-open")) handleEscape(event);
    return true;
  }
  return false;
}

function handleShortcut(event) {
  if (document.querySelector("dialog[open]")) return;
  const key = event.key.toLowerCase();
  if (handleGlobalKeys(event, key) || isTyping(event.target)) return;
  if ((event.ctrlKey || event.metaKey) && key === "z") {
    event.preventDefault();
    travel(event.shiftKey ? "future" : "history", event.shiftKey ? "history" : "future");
  }
  if ((event.ctrlKey || event.metaKey) && key === "y") travel("future", "history");
  if ((event.ctrlKey || event.metaKey) && key === "a" && state.keymap) {
    event.preventDefault();
    selectAll();
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === "?") showHelp();
  if (event.key.toLowerCase() === "c" && state.keymap) toggleMode();
  if (event.key === "Delete" || (event.key === "Backspace" && event.target.matches(".key"))) clearSelectedKey(event);
  if (/^[0-7]$/.test(event.key) && state.keymap && Number(event.key) < state.keymap.layers.length) switchLayer(Number(event.key));
}

function bindWelcome() {
  document.querySelectorAll("[data-action]").forEach((button) => {
    const actions = { "open-folder": openFolder, "open-file": () => byId("file-input").click() };
    button.addEventListener("click", actions[button.dataset.action]);
    if (button.dataset.action === "open-folder") button.disabled = !folderSyncSupported;
  });
  renderHero(byId("hero-board"));
}

function scheduleResize() {
  let frame = 0;
  window.addEventListener("resize", () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => state.keymap && render());
  });
}

function closeSettingsAfter(action) {
  return (event) => {
    if (byId("settings-menu").matches(":popover-open")) byId("settings-menu").hidePopover();
    action(event);
  };
}

function bindSettingsMenu() {
  attachPopover(byId("settings-menu"), { anchor: () => byId("settings-button"), align: "end" });
  byId("open-folder").disabled = !folderSyncSupported;
  if (!folderSyncSupported) byId("open-folder").querySelector(".pill").textContent = "Chromium only";
  byId("new-layout").addEventListener("click", closeSettingsAfter(newLayout));
  byId("open-folder").addEventListener("click", closeSettingsAfter(openFolder));
  byId("open-file").addEventListener("click", closeSettingsAfter(() => byId("file-input").click()));
  byId("download-c").addEventListener("click", closeSettingsAfter(downloadKeymap));
  byId("download-zip").addEventListener("click", closeSettingsAfter(downloadZip));
  byId("theme-toggle").addEventListener("click", toggleTheme);
  byId("open-lighting").addEventListener("click", closeSettingsAfter(showLighting));
  document.querySelectorAll("[data-open-help]").forEach((button) => button.addEventListener("click", closeSettingsAfter(showHelp)));
}

function bindControls() {
  bindSettingsMenu();
  byId("file-input").addEventListener("change", (event) => event.target.files[0] && openFile(event.target.files[0]));
  byId("load-demo").addEventListener("click", loadDemo);
  byId("undo").addEventListener("click", () => travel("history", "future"));
  byId("redo").addEventListener("click", () => travel("future", "history"));
  byId("open-flash").addEventListener("click", showFlash);
  document.querySelectorAll("#mode-toggle [data-mode]").forEach((button) => button.addEventListener("click", () => setMode(button.dataset.mode)));
  document.querySelectorAll("dialog [data-close]").forEach((button) => button.addEventListener("click", () => button.closest("dialog").close()));
  byId("help").addEventListener("click", (event) => event.target === byId("help") && byId("help").close());
  document.addEventListener("keydown", handleShortcut);
  bindWelcome();
  scheduleResize();
}

function restoreLastSession() {
  const text = localStorage.getItem("lastKeymap");
  if (!text || state.keymap) return;
  try {
    loadKeymap(text, { kind: "file", name: "last session (browser storage)", files: new Map() });
  } catch {
    localStorage.removeItem("lastKeymap");
  }
}

async function start() {
  installTheme();
  installTooltips();
  bindControls();
  autoBuilder.subscribe(showBuildStatus);
  const folderRemembered = folderSyncSupported && (await offerReconnect().then((result) => result !== false).catch(() => false));
  if (!folderRemembered) restoreLastSession();
}

start();
window.layoutEditor = { state, attachFolder, loadKeymap, openFile };
