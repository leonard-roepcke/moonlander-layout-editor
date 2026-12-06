import { fitBoard, layerColors, renderBoard } from "./board.js";
import { renderEditor } from "./editor-panel.js";
import { MAX_LAYERS, parseKeymap, serializeKeymap, withKey, withNewLayer, withoutLastLayer, withSwappedKeys } from "./keymap.js";
import { connectFolder, folderSyncSupported, hasPermission, rememberFolder, rememberedFolder, requestPermission } from "./sync.js";
import { readZip, writeZip } from "./zip.js";

const byId = (id) => document.getElementById(id);
const state = { keymap: null, layer: 0, selected: null, history: [], future: [], connection: null, origin: null, flashKeys: new Set() };
const historyLimit = 200;

function setStatus(html, isError = false) {
  byId("status").innerHTML = html;
  byId("status").classList.toggle("error", isError);
}

function escapeHtml(text) {
  return text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
}

function toast(text) {
  document.querySelector(".toast")?.remove();
  const element = Object.assign(document.createElement("div"), { className: "toast", textContent: text });
  document.body.append(element);
  setTimeout(() => element.remove(), 4000);
}

function originStatus() {
  if (!state.origin) return "";
  if (state.connection) return `<span class="live">● Live</span> — syncing <code>${escapeHtml(state.connection.folderName)}/${escapeHtml(state.connection.path)}</code>`;
  return `Opened <code>${escapeHtml(state.origin.name)}</code> (not synced to disk — download when done)`;
}

function render() {
  if (!state.keymap) return;
  byId("welcome").hidden = true;
  byId("workspace").hidden = false;
  byId("undo").disabled = state.history.length === 0;
  byId("redo").disabled = state.future.length === 0;
  byId("download-c").disabled = false;
  byId("download-zip").disabled = false;
  renderLayers();
  fitBoard(byId("board"));
  renderBoard(byId("board"), state, { onSelect: selectKey, onSwap: swapKeys });
  renderEditor(byId("editor"), state, setSelectedKey);
  state.flashKeys = new Set();
}

function layerButton(index) {
  const button = Object.assign(document.createElement("button"), { textContent: `Layer ${index}`, className: `layer-tab${index === state.layer ? " active" : ""}` });
  button.style.setProperty("--layer-color", layerColors[index % layerColors.length]);
  button.addEventListener("click", () => {
    state.layer = index;
    render();
  });
  return button;
}

function renderLayers() {
  const add = Object.assign(document.createElement("button"), { textContent: "+ Layer", disabled: state.keymap.layers.length >= MAX_LAYERS });
  add.addEventListener("click", () => commit(withNewLayer(state.keymap), state.keymap.layers.length));
  const remove = Object.assign(document.createElement("button"), { textContent: "− Last layer", className: "danger", disabled: state.keymap.layers.length <= 1 });
  remove.addEventListener("click", () => confirm(`Delete layer ${state.keymap.layers.length - 1}?`) && commit(withoutLastLayer(state.keymap), Math.min(state.layer, state.keymap.layers.length - 2)));
  byId("layers").replaceChildren(...state.keymap.layers.map((_, index) => layerButton(index)), add, remove);
  byId("layers").append(Object.assign(document.createElement("span"), { className: "small", textContent: state.origin ? ` ${state.keymap.layers.length} layers` : "" }));
}

function selectKey(index) {
  state.selected = state.selected === index ? null : index;
  render();
}

async function persist() {
  const text = serializeKeymap(state.keymap);
  if (!state.connection) {
    localStorage.setItem("lastKeymap", text);
    return;
  }
  try {
    await state.connection.write(text);
    setStatus(`${originStatus()} · saved ${new Date().toLocaleTimeString()}`);
  } catch (error) {
    setStatus(`Could not write keymap.c: ${escapeHtml(error.message)}`, true);
  }
}

function commit(keymap, layer = state.layer) {
  if (keymap === state.keymap) return;
  state.history = [...state.history.slice(-historyLimit), state.keymap];
  state.future = [];
  state.keymap = keymap;
  state.layer = layer;
  render();
  persist();
}

function setSelectedKey(keycode) {
  if (state.keymap.layers[state.layer][state.selected] === keycode) return;
  commit(withKey(state.keymap, state.layer, state.selected, keycode));
}

function swapKeys(from, to) {
  commit(withSwappedKeys(state.keymap, state.layer, from, to));
  state.selected = to;
  render();
}

function travel(from, to) {
  if (!state[from].length) return;
  state[to] = [...state[to], state.keymap];
  state.keymap = state[from].at(-1);
  state[from] = state[from].slice(0, -1);
  state.layer = Math.min(state.layer, state.keymap.layers.length - 1);
  render();
  persist();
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
  setStatus(originStatus());
  if (!state.connection) localStorage.setItem("lastKeymap", text);
  render();
}

function applyExternalChange(text, error) {
  if (error) return setStatus(`Lost access to keymap.c: ${escapeHtml(error.message)}`, true);
  let next;
  try {
    next = parseKeymap(text);
  } catch (parseError) {
    return setStatus(`keymap.c changed on disk but could not be read: ${escapeHtml(parseError.message)} (waiting for a valid version)`, true);
  }
  const changes = changedKeys(state.keymap, next);
  state.history = [...state.history.slice(-historyLimit), state.keymap];
  state.future = [];
  state.keymap = next;
  if (changes.length && !changes.some((change) => change.layer === state.layer)) state.layer = changes[0].layer;
  state.layer = Math.min(state.layer, next.layers.length - 1);
  state.flashKeys = new Set(changes.filter((change) => change.layer === state.layer).map((change) => change.index));
  setStatus(`${originStatus()} · reloaded from disk ${new Date().toLocaleTimeString()}`);
  toast(changes.length ? `keymap.c changed on disk: ${changes.length} key${changes.length === 1 ? "" : "s"} updated` : "keymap.c changed on disk");
  render();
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
    if (error.name !== "AbortError") setStatus(escapeHtml(error.message), true);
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
    setStatus(`Could not open ${escapeHtml(file.name)}: ${escapeHtml(error.message)}`, true);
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
  if (!folder) return;
  if (await hasPermission(folder)) return attachFolder(folder).catch((error) => setStatus(escapeHtml(error.message), true));
  byId("reconnect-name").textContent = folder.name;
  byId("reconnect").hidden = false;
  byId("reconnect-button").onclick = async () => (await requestPermission(folder)) && attachFolder(folder).catch((error) => setStatus(escapeHtml(error.message), true));
}

function handleShortcut(event) {
  if (event.target.matches("input, select, textarea")) return;
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && key === "z") {
    event.preventDefault();
    travel(event.shiftKey ? "future" : "history", event.shiftKey ? "history" : "future");
  }
  if ((event.ctrlKey || event.metaKey) && key === "y") travel("future", "history");
  if (event.key === "Escape" && state.selected !== null) selectKey(state.selected);
  if (/^[1-8]$/.test(event.key) && !event.ctrlKey && state.keymap && Number(event.key) <= state.keymap.layers.length) {
    state.layer = Number(event.key) - 1;
    render();
  }
}

function bindControls() {
  byId("open-folder").disabled = !folderSyncSupported;
  if (!folderSyncSupported) byId("open-folder").title = "Live folder sync needs a Chromium-based browser (Chrome, Chromium, Edge, Brave).";
  byId("open-folder").addEventListener("click", openFolder);
  byId("open-file").addEventListener("click", () => byId("file-input").click());
  byId("file-input").addEventListener("change", (event) => event.target.files[0] && openFile(event.target.files[0]));
  byId("load-demo").addEventListener("click", loadDemo);
  byId("undo").addEventListener("click", () => travel("history", "future"));
  byId("redo").addEventListener("click", () => travel("future", "history"));
  byId("download-c").addEventListener("click", () => download(new Blob([serializeKeymap(state.keymap)], { type: "text/x-c" }), "keymap.c"));
  byId("download-zip").addEventListener("click", downloadZip);
  document.addEventListener("keydown", handleShortcut);
  window.addEventListener("resize", () => state.keymap && render());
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
  bindControls();
  if (folderSyncSupported) await offerReconnect().catch(() => undefined);
  restoreLastSession();
}

start();
window.layoutEditor = { state, attachFolder, loadKeymap, openFile };
