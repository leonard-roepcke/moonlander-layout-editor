import { focusKey, layerColor, renderBoard } from "./board.js";
import { createFlashDialog } from "./flash-dialog.js";
import { createAutoBuilder } from "./autobuild.js";
import { focusEditor, renderEditor } from "./editor-panel.js";
import { MAX_LAYERS, parseKeymap, serializeKeymap, withKey, withNewLayer, withoutLayer, withSwappedKeys } from "./keymap.js";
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
const state = { keymap: null, layer: 0, selected: null, cursor: 0, history: [], future: [], connection: null, origin: null, flashKeys: new Set(), changedLayers: new Set(), diskText: "", expectedDisk: "" };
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
  byId("download-zip").disabled = false;
  document.documentElement.style.setProperty("--layer-color", layerColor(state.layer));
  byId("board-layer-name").textContent = `Layer ${state.layer}`;
  byId("board-layer-sub").hidden = state.layer !== 0;
}

function render() {
  if (!state.keymap) return;
  renderChrome();
  renderLayers(byId("layers"), state, { onSwitch: switchLayer, onAdd: addLayer, onDelete: deleteLayer, onHighlight: highlightLayer });
  renderBoard(byId("board"), state, { onSelect: selectKey, onSwap: swapKeys, onNavigate: navigateTo, onActivate: activateKey });
  renderEditor(byId("editor"), state, { onChange: setSelectedKey, onDeselect: deselect, onGoToLayer: switchLayer, onSelectKey: jumpToKey });
  state.flashKeys = new Set();
  scheduleBuild();
}

function highlightLayer(layer) {
  if (layer === null) delete byId("board").dataset.highlight;
  else byId("board").dataset.highlight = String(layer);
}

function switchLayer(index) {
  state.layer = index;
  state.changedLayers.delete(index);
  render();
}

function addLayer() {
  if (state.keymap.layers.length >= MAX_LAYERS) return toast(`A layout can have at most ${MAX_LAYERS} layers here`, "info");
  commit(withNewLayer(state.keymap), state.keymap.layers.length);
}

function navigateTo(index) {
  state.selected = index;
  state.cursor = index;
  render();
  focusKey(byId("board"), index);
}

function activateKey(index) {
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

function selectKey(index) {
  state.selected = state.selected === index ? null : index;
  state.cursor = index;
  render();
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

function commit(keymap, layer = state.layer) {
  if (keymap === state.keymap) return;
  state.history = [...state.history.slice(-historyLimit), { before: state.keymap, after: keymap }];
  state.future = [];
  const base = state.keymap;
  state.keymap = keymap;
  state.layer = layer;
  render();
  persist(base);
}

function setSelectedKey(keycode) {
  if (state.keymap.layers[state.layer][state.selected] === keycode) return render();
  commit(withKey(state.keymap, state.layer, state.selected, keycode));
}

function swapKeys(from, to) {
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
  const next = mergedOnto(state.keymap, source, target) ?? target;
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
    deleteLayer: confirmLayerDeletion,
    toggleTheme: () => toast(`${toggleTheme() === "light" ? "Light" : "Dark"} theme`, "info"),
    showHelp,
    showFlash,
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

function showHelp() {
  if (!byId("help").open) byId("help").showModal();
}

function isTyping(target) {
  return target.matches("input, select, textarea") && !target.matches('input[type="checkbox"]');
}

function handleEscape(event) {
  if (byId("editor").contains(event.target) && state.selected !== null) return focusKey(byId("board"), state.selected);
  if (state.selected !== null) deselect();
}

function clearSelectedKey(event) {
  if (state.selected === null || !state.keymap) return;
  event.preventDefault();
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
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === "?") showHelp();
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
  byId("open-folder").addEventListener("click", closeSettingsAfter(openFolder));
  byId("open-file").addEventListener("click", closeSettingsAfter(() => byId("file-input").click()));
  byId("download-c").addEventListener("click", closeSettingsAfter(downloadKeymap));
  byId("download-zip").addEventListener("click", closeSettingsAfter(downloadZip));
  byId("theme-toggle").addEventListener("click", toggleTheme);
  document.querySelectorAll("[data-open-help]").forEach((button) => button.addEventListener("click", closeSettingsAfter(showHelp)));
}

function bindControls() {
  bindSettingsMenu();
  byId("file-input").addEventListener("change", (event) => event.target.files[0] && openFile(event.target.files[0]));
  byId("load-demo").addEventListener("click", loadDemo);
  byId("undo").addEventListener("click", () => travel("history", "future"));
  byId("redo").addEventListener("click", () => travel("future", "history"));
  byId("open-palette").addEventListener("click", showPalette);
  byId("open-flash").addEventListener("click", showFlash);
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
