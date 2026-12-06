import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { defaultTypeColors, hexToHsv, hsvToHex } from "../js/colors.js";
import { layerColors } from "../js/board.js";

const port = 8765 + Math.floor(Math.random() * 1000);
const root = new URL("..", import.meta.url).pathname;
const outputDir = `${root}test-results`;
const browserPath = process.env.CHROMIUM_PATH ?? "/usr/bin/chromium";

function startServer() {
  const server = spawn("python3", ["-m", "http.server", String(port), "--bind", "127.0.0.1"], { cwd: root, stdio: "ignore" });
  return new Promise((resolve) => setTimeout(() => resolve(server), 600));
}

async function keyText(page, index) {
  return page.locator(`.key[data-index="${index}"] .tap`).textContent();
}

async function openSettings(page) {
  if (await page.locator("#settings-menu:popover-open").count()) return;
  await page.click("#settings-button");
  await page.waitForSelector("#settings-menu:popover-open #open-file");
}

async function layerCodes(page) {
  return page.evaluate(() => window.layoutEditor.state.keymap.layers.flat());
}

async function openLayerMenu(page, layer) {
  const tab = page.locator(`.layer-tab >> nth=${layer}`);
  if (!(await tab.evaluate((node) => node.classList.contains("active")))) await tab.click();
  assert.equal(await tab.evaluate((node) => node.classList.contains("active")), true, "first click switches to the layer");
  await tab.click();
  await page.waitForSelector("#layer-menu:popover-open");
}

async function loadDemoKeymap(page) {
  await page.evaluate(async () => window.layoutEditor.loadKeymap(await (await fetch("demo/keymap.c")).text(), { kind: "demo", name: "demo/keymap.c", files: new Map() }));
}

const steps = [];
function step(name, action) {
  steps.push({ name, action });
}

step("demo renders 72 keys and 3 layers", async (page) => {
  await page.click("#load-demo");
  await page.waitForSelector(".key");
  assert.equal(await page.locator(".key").count(), 72);
  assert.equal(await page.locator(".layer-tab").count(), 3);
  assert.equal(await keyText(page, 15), "Q");
});

step("header is compact: settings menu holds files, downloads, theme and help", async (page) => {
  for (const id of ["#open-folder", "#open-file", "#download-c", "#download-zip", "#theme-toggle"]) assert.equal(await page.locator(id).isVisible(), false, `${id} hidden until the menu opens`);
  assert.equal(await page.locator("#status").isVisible(), false, "no status line without an error");
  await openSettings(page);
  for (const id of ["#open-folder", "#open-file", "#download-c", "#download-zip", "#theme-toggle", "#settings-menu [data-open-help]"]) assert.equal(await page.locator(id).isVisible(), true, `${id} in the menu`);
  assert.equal(await page.locator("#download-c").isEnabled(), true);
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.evaluate(() => document.activeElement.closest("#settings-menu") !== null), true, "arrow keys move inside the menu");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#settings-menu:popover-open").count(), 0, "Escape closes the menu");
  await openSettings(page);
  await page.click("#settings-menu [data-open-help]");
  await page.waitForSelector("#help[open]");
  assert.equal(await page.locator("#settings-menu:popover-open").count(), 0, "running an item closes the menu");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+k");
  await page.waitForSelector("#palette[open]");
  await page.keyboard.press("Escape");
});

step("picker changes a key, undo and redo work", async (page) => {
  await page.click('.key[data-index="15"]');
  await page.fill('.editor input[type="search"]', "");
  await page.click('.picker button[title="KC_W"]');
  assert.equal(await keyText(page, 15), "W");
  await page.click("#undo");
  assert.equal(await keyText(page, 15), "Q");
  await page.click("#redo");
  assert.equal(await keyText(page, 15), "W");
});

step("type switch to layer-tap and raw edit", async (page) => {
  await page.click('.key[data-index="29"]');
  await page.selectOption(".editor select", "layertap");
  const code = await page.evaluate(() => window.layoutEditor.state.keymap.layers[0][29]);
  assert.equal(code, "LT(1, KC_A)");
  const raw = page.locator('.editor input[type="text"]');
  await raw.fill("MT(MOD_LCTL | MOD_LSFT, KC_B)");
  await raw.press("Enter");
  assert.equal(await page.evaluate(() => window.layoutEditor.state.keymap.layers[0][29]), "MT(MOD_LCTL | MOD_LSFT, KC_B)");
  assert.match(await page.locator('.key[data-index="29"] .hold').textContent(), /⌃⇧/);
});

step("drag swaps keys", async (page) => {
  await page.dragAndDrop('.key[data-index="16"]', '.key[data-index="17"]');
  assert.equal(await keyText(page, 16), "E");
  assert.equal(await keyText(page, 17), "W");
});

async function addPresetLayer(page, preset) {
  await page.click(".layer-new");
  await page.waitForSelector("#preset-menu:popover-open");
  await page.click(`#preset-menu [data-preset="${preset}"]`);
  assert.equal(await page.locator("#preset-menu:popover-open").count(), 0);
}

async function readDisk(page) {
  return page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const file = await (await (await root.getDirectoryHandle("layout")).getDirectoryHandle("zsa_source")).getFileHandle("keymap.c");
    return (await file.getFile()).text();
  });
}

async function selection(page) {
  return page.evaluate(() => {
    const { selected, selection: chosen } = window.layoutEditor.state;
    return chosen.length ? chosen : selected === null ? [] : [selected];
  });
}

step("the + card adds a layer, the layer menu deletes it", async (page) => {
  await page.click(".layer-new");
  await page.waitForSelector("#preset-menu:popover-open");
  assert.equal(await page.locator("#preset-menu .preset-option").count(), 4, "transparent, blocked, QWERTZ and copy");
  await page.click('#preset-menu [data-preset="transparent"]');
  assert.equal(await page.locator(".layer-tab").count(), 4);
  assert.equal(await page.evaluate(() => window.layoutEditor.state.layer), 3, "new layer is opened");
  assert.equal(await page.evaluate(() => window.layoutEditor.state.keymap.layers[3].every((code) => code === "KC_TRANSPARENT")), true);
  await openLayerMenu(page, 3);
  await page.click("#layer-menu button.danger");
  await page.waitForSelector("#layer-menu .confirm-delete");
  assert.match(await page.locator("#layer-menu").textContent(), /No other key leads to this layer/);
  await page.click("#layer-menu .confirm-delete");
  assert.equal(await page.locator(".layer-tab").count(), 3);
  assert.equal(await page.locator("#layer-menu:popover-open").count(), 0);
});

step("downloaded keymap.c parses and contains edits", async (page) => {
  await openSettings(page);
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download-c")]);
  const text = await (await download.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString());
  assert.match(text, /LAYOUT_moonlander\(/);
  assert.match(text, /MT\(MOD_LCTL \| MOD_LSFT, KC_B\)/);
});

step("zip round trip through import and export", async (page) => {
  await page.evaluate(async () => {
    const { writeZip } = await import("./js/zip.js");
    const source = await (await fetch("demo/keymap.c")).text();
    const zip = writeZip(new Map([["layout_source/keymap.c", source], ["layout_source/rules.mk", "REPEAT_KEY_ENABLE = yes\n"]]));
    await window.layoutEditor.openFile(new File([zip], "layout.zip"));
  });
  assert.equal(await keyText(page, 15), "Q");
  await openSettings(page);
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download-zip")]);
  const bytes = Buffer.concat(await (await download.createReadStream()).toArray());
  const names = await page.evaluate(async (data) => {
    const { readZip } = await import("./js/zip.js");
    const files = await readZip(new Uint8Array(data).buffer);
    return [...files.keys()];
  }, [...bytes]);
  assert.deepEqual(names.sort(), ["layout_source/keymap.c", "layout_source/rules.mk"]);
});

step("live folder sync: external edits appear, UI edits are written", async (page) => {
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle("layout", { create: true });
    const nested = await folder.getDirectoryHandle("zsa_source", { create: true });
    const file = await nested.getFileHandle("keymap.c", { create: true });
    const writable = await file.createWritable();
    await writable.write(await (await fetch("demo/keymap.c")).text());
    await writable.close();
    await window.layoutEditor.attachFolder(folder);
  });
  await page.waitForSelector("#sync.live");
  assert.equal(await page.locator("#sync").textContent(), "layout");
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const file = await (await (await root.getDirectoryHandle("layout")).getDirectoryHandle("zsa_source")).getFileHandle("keymap.c");
    const text = (await (await file.getFile()).text()).replace("KC_Q,", "KC_Z,").replace("KC_F1,", "KC_F13,");
    await new Promise((resolve) => setTimeout(resolve, 50));
    const writable = await file.createWritable();
    await writable.write(text);
    await writable.close();
  });
  await page.waitForFunction(() => document.querySelector('.key[data-index="15"] .tap')?.textContent === "Z", null, { timeout: 4000 });
  await page.waitForSelector(".toast");
  assert.match(await page.locator(".toast").textContent(), /2 keys updated/);
  await page.evaluate(() => document.querySelector(".toast")?.remove());
  await page.click('.key[data-index="16"]');
  await page.click('.picker button[title="KC_K"]');
  await page.waitForTimeout(300);
  const written = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const file = await (await (await root.getDirectoryHandle("layout")).getDirectoryHandle("zsa_source")).getFileHandle("keymap.c");
    return (await file.getFile()).text();
  });
  assert.match(written, /KC_Z,\s+KC_K,/);
  await page.waitForTimeout(1500);
  assert.equal(await keyText(page, 16), "K");
  assert.equal(await page.locator(".toast").count(), 0, "own write must not trigger a reload toast");
});

step("simultaneous disk and UI edits are both kept", async (page) => {
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const file = await (await (await root.getDirectoryHandle("layout")).getDirectoryHandle("zsa_source")).getFileHandle("keymap.c");
    const text = (await (await file.getFile()).text()).replace("KC_E,", "KC_F14,");
    const writable = await file.createWritable();
    await writable.write(text);
    await writable.close();
    document.querySelector('.key[data-index="18"]').click();
    document.querySelector('.picker button[title="KC_J"]').click();
  });
  await page.waitForTimeout(2000);
  const written = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const file = await (await (await root.getDirectoryHandle("layout")).getDirectoryHandle("zsa_source")).getFileHandle("keymap.c");
    return (await file.getFile()).text();
  });
  assert.match(written, /KC_F14,/, "disk edit lost");
  assert.match(written, /KC_F14,\s+KC_J,/, "UI edit lost");
  assert.equal(await keyText(page, 17), "F14");
  assert.equal(await keyText(page, 18), "J");
});

step("New layout replaces the live folder's keymap.c and undo restores it", async (page) => {
  const before = await readDisk(page);
  await openSettings(page);
  await page.click("#new-layout");
  await page.waitForSelector("#confirm[open]");
  assert.match(await page.locator("#confirm").textContent(), /layout/);
  await page.click('#confirm [data-choice="confirm"]');
  await page.waitForFunction(() => window.layoutEditor.state.keymap.layers.length === 1);
  await page.waitForTimeout(300);
  const written = await readDisk(page);
  assert.match(written, /DE_Z/);
  assert.match(written, /#include "keymap_german\.h"/);
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(400);
  assert.equal(await page.locator(".layer-tab").count(), 3);
  assert.equal(await readDisk(page), before);
});

step("external edit on another layer keeps the view, undo keeps external edits", async (page) => {
  await page.click(".layer-tab >> nth=0");
  await page.click('.key[data-index="19"]');
  await page.click('.picker button[title="KC_V"]');
  await page.waitForTimeout(300);
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const file = await (await (await root.getDirectoryHandle("layout")).getDirectoryHandle("zsa_source")).getFileHandle("keymap.c");
    const text = (await (await file.getFile()).text()).replace("KC_F2,", "KC_F15,");
    const writable = await file.createWritable();
    await writable.write(text);
    await writable.close();
  });
  await page.waitForSelector(".layer-tab.changed", { timeout: 4000 });
  assert.equal(await page.evaluate(() => window.layoutEditor.state.layer), 0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(400);
  assert.equal(await keyText(page, 19), "T");
  const layer1 = await page.evaluate(() => window.layoutEditor.state.keymap.layers[1][2]);
  assert.equal(layer1, "KC_F15");
});

step("one-click flash: compiles via helper, detects the board and flashes", async (page) => {
  await page.click("#open-flash");
  await page.waitForSelector(".track-step.done >> text=Firmware ready", { timeout: 10000 });
  await page.waitForSelector("text=Done. Your new layout is on the keyboard.", { timeout: 15000 });
  const result = await page.evaluate(() => ({
    build: window.mockBuilds.at(-1),
    flashed: Array.from({ length: 5000 }, (_, i) => window.mockUsbFlash.get(0x08002000 + i) === ((i * 13) & 0xff)).every(Boolean),
    revision: localStorage.getItem("moonlanderRevision"),
  }));
  assert.equal(result.build.revision, "revb");
  assert.match(result.build.files["keymap.c"], /LAYOUT_moonlander/);
  assert.equal(result.flashed, true);
  assert.equal(result.revision, "revb");
  await page.screenshot({ path: `${outputDir}/flash.png` });
  const buildsBefore = await page.evaluate(() => window.mockBuilds.length);
  await page.click(".flash-body button.primary.large");
  await page.waitForSelector("text=Done. Your new layout is on the keyboard.", { timeout: 15000 });
  assert.equal(await page.evaluate(() => window.mockBuilds.length), buildsBefore, "unchanged layout reuses the background build");
  await page.click("#flash [data-close]");
  await page.evaluate(() => document.activeElement?.blur());
});

step("flash assistant explains a missing build helper", async (page) => {
  await page.evaluate(() => (window.mockHelperDown = true));
  await page.click("#open-flash");
  await page.waitForSelector(".assist-command code");
  assert.match(await page.locator(".assist-command code").textContent(), /install-helper\.sh/);
  assert.equal(await page.locator(".flash-track").isVisible(), false, "the helper screen shows one instruction, no progress track");
  await page.evaluate(() => (window.mockHelperDown = false));
  await page.click("#flash [data-close]");
  await page.evaluate(() => document.activeElement?.blur());
});

step("broken file on disk shows error and keeps layout", async (page) => {
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const file = await (await (await root.getDirectoryHandle("layout")).getDirectoryHandle("zsa_source")).getFileHandle("keymap.c");
    const writable = await file.createWritable();
    await writable.write("garbage");
    await writable.close();
  });
  await page.waitForSelector("#status.error", { timeout: 4000 });
  assert.equal(await keyText(page, 16), "K");
  await page.click("#status .status-dismiss");
  assert.equal(await page.locator("#status").isVisible(), false);
});

async function editorState(page) {
  return page.evaluate(() => ({ layer: window.layoutEditor.state.layer, selected: window.layoutEditor.state.selected, keys: window.layoutEditor.state.keymap.layers }));
}

async function runPalette(page, query) {
  await page.keyboard.press("Control+k");
  await page.waitForSelector("#palette[open]");
  await page.keyboard.type(query);
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#palette[open]").count(), 0, "palette closes after running a command");
}

step("command palette runs actions, jumps to keys and assigns keycodes", async (page) => {
  await runPalette(page, "load demo");
  await page.waitForFunction(() => window.layoutEditor.state.origin?.kind === "demo");
  assert.equal(await keyText(page, 15), "Q");
  await runPalette(page, "go to layer 1");
  assert.equal((await editorState(page)).layer, 1);
  await runPalette(page, "F5");
  const jumped = await editorState(page);
  assert.deepEqual([jumped.layer, jumped.selected], [1, 5]);
  await runPalette(page, "assign enter");
  assert.equal((await editorState(page)).keys[1][5], "KC_ENTER");
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#palette[open]").count(), 0, "Escape closes the palette");
});

step("arrow keys move the selection, Enter edits, Delete clears", async (page) => {
  await page.keyboard.press("0");
  await page.click('.key[data-index="15"]');
  await page.keyboard.press("ArrowRight");
  assert.equal((await editorState(page)).selected, 16);
  await page.keyboard.press("ArrowDown");
  assert.equal((await editorState(page)).selected, 30);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.index), "30");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.matches('.editor input[type="search"]')), true);
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.index), "30");
  await page.keyboard.press("Delete");
  assert.equal((await editorState(page)).keys[0][30], "KC_TRANSPARENT");
  await page.keyboard.press("Escape");
  assert.equal((await editorState(page)).selected, null);
});

step("press-a-key assigns physical keys and shortcuts", async (page) => {
  await page.click('.key[data-index="17"]');
  await page.click(".editor .capture");
  await page.keyboard.press("g");
  assert.equal((await editorState(page)).keys[0][17], "KC_G");
  await page.click(".editor .capture");
  await page.keyboard.press("Control+c");
  assert.equal((await editorState(page)).keys[0][17], "LCTL(KC_C)");
});

step("help dialog opens with ? and closes with Escape", async (page) => {
  await page.click('.key[data-index="17"]');
  await page.keyboard.press("?");
  await page.waitForSelector("#help[open]");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#help[open]").count(), 0);
});

step("deleting a middle layer from the layer menu renumbers references, undo restores it", async (page) => {
  await loadDemoKeymap(page);
  const before = await layerCodes(page);
  assert.ok(before.includes("MO(1)") && before.includes("LT(1, KC_GRAVE)") && before.includes("LT(2, KC_SCLN)"));
  await openLayerMenu(page, 1);
  await page.click("#layer-menu button.danger");
  await page.waitForSelector("#layer-menu .ref-list");
  assert.equal(await page.locator("#layer-menu .ref-list li").count(), 4, "MO(1), TG(1) twice and LT(1, …) lead to layer 1");
  assert.match(await page.locator("#layer-menu .ref-list").textContent(), /LT\(1, KC_GRAVE\)→ types /);
  await page.click("#layer-menu .confirm-delete");
  assert.equal(await page.locator(".layer-tab").count(), 2);
  const after = await layerCodes(page);
  assert.equal(after.some((code) => /^(MO|TG)\(1\)$/.test(code)), false, "keys that led to the deleted layer are disabled");
  assert.ok(after.includes("KC_GRAVE"), "layer-tap to the deleted layer keeps its tap key");
  assert.ok(after.includes("LT(1, KC_SCLN)"), "LT(2, …) now points to layer 1");
  assert.equal(after.includes("LT(2, KC_SCLN)"), false);
  await page.keyboard.press("Control+z");
  assert.equal(await page.locator(".layer-tab").count(), 3, "undo brings the layer back");
  assert.deepEqual(await layerCodes(page), before);
});

step("layer options button and palette both offer deleting any layer", async (page) => {
  await page.hover(".layer-card >> nth=2");
  await page.click(".layer-card >> nth=2 >> .layer-more");
  await page.waitForSelector("#layer-menu:popover-open >> text=Delete layer 2");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#layer-menu:popover-open").count(), 0);
  await page.keyboard.press("0");
  await runPalette(page, "delete layer 0");
  await page.waitForSelector("#layer-menu:popover-open .confirm-delete");
  await page.click("#layer-menu .ghost");
  assert.equal(await page.locator("#layer-menu .confirm-delete").count(), 0, "cancel goes back");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".layer-tab").count(), 3);
});

step("Flash button shows the background build state", async (page) => {
  await page.waitForSelector('#open-flash[data-build="ready"]', { timeout: 6000 });
  assert.equal(await page.locator("#open-flash .build-badge").isVisible(), true, "ready badge");
  const demo = await page.evaluate(async () => (await (await fetch("demo/keymap.c")).text()));
  const load = (text) => page.evaluate((source) => window.layoutEditor.loadKeymap(source, { kind: "file", name: "keymap.c", files: new Map() }), text);
  await load(demo.replace("KC_Q,", "KC_Z,"));
  await page.waitForFunction(() => {
    const button = document.querySelector("#open-flash");
    return button.dataset.build === "building" && getComputedStyle(button.querySelector(".flash-glyph"), "::after").content !== "none";
  }, null, { timeout: 4000, polling: 20 });
  await page.waitForSelector('#open-flash[data-build="ready"]', { timeout: 4000 });
  await load(demo.replace("KC_Q,", "BROKEN,"));
  await page.waitForSelector('#open-flash[data-build="error"]', { timeout: 4000 });
  assert.match(await page.getAttribute("#open-flash", "data-tip"), /does not compile/);
  await page.click("#open-flash");
  await page.waitForSelector(".flash-error", { timeout: 6000 });
  assert.match(await page.locator(".flash-error").textContent(), /BROKEN/);
  assert.equal(await page.locator(".flash-log pre").isVisible(), false, "compile log is collapsed");
  await page.click(".flash-log summary");
  assert.equal(await page.locator(".flash-log pre").isVisible(), true);
  await page.click("#flash [data-close]");
  await loadDemoKeymap(page);
  await page.waitForSelector('#open-flash[data-build="ready"]', { timeout: 6000 });
});

step("menu is a hamburger; New layout starts a QWERTZ layout, cancel keeps the current one", async (page) => {
  await loadDemoKeymap(page);
  assert.equal(await page.locator("#settings-button use").getAttribute("href"), "#i-menu");
  await openSettings(page);
  await page.click("#new-layout");
  await page.click('#confirm [data-choice="cancel"]');
  assert.equal(await page.locator(".layer-tab").count(), 3, "cancel keeps the layout");
  await openSettings(page);
  await page.click("#new-layout");
  await page.click('#confirm [data-choice="confirm"]');
  await page.waitForFunction(() => window.layoutEditor.state.keymap.layers.length === 1);
  const fresh = await page.evaluate(() => window.layoutEditor.state.keymap);
  assert.equal(fresh.layers[0][21], "DE_Z");
  assert.equal(fresh.layers[0][44], "DE_Y");
  assert.match(fresh.source, /keymap_german\.h/);
  assert.equal(await keyText(page, 26), "Ü");
  await page.keyboard.press("Control+z");
  assert.equal(await page.locator(".layer-tab").count(), 3, "undo restores the previous layout");
});

step("How to use lives in the menu; the main screen has no instructions", async (page) => {
  assert.equal(await page.locator(".board-hint").count(), 0);
  const panel = await page.locator("#editor").textContent();
  assert.doesNotMatch(panel, /Reading the keys|How it.s reached|Select a key/);
  await openSettings(page);
  await page.click("#how-to-use");
  await page.waitForSelector("#help[open]");
  const guide = await page.locator("#help").textContent();
  for (const topic of ["Editing keys", "Selecting several keys", "Layers", "Reading the keys", "Keyboard shortcuts"]) assert.match(guide, new RegExp(topic));
  await page.keyboard.press("Escape");
});

step("layer presets: blocked, QWERTZ and copy of the current layer", async (page) => {
  await loadDemoKeymap(page);
  await addPresetLayer(page, "blocked");
  assert.equal(await page.evaluate(() => window.layoutEditor.state.keymap.layers[3].every((code) => code === "KC_NO")), true);
  await addPresetLayer(page, "qwertz");
  const german = await page.evaluate(() => window.layoutEditor.state.keymap);
  assert.equal(german.layers[4][21], "DE_Z");
  assert.match(german.source, /#include QMK_KEYBOARD_H\n#include "keymap_german\.h"/);
  await page.keyboard.press("1");
  await addPresetLayer(page, "copy");
  const copied = await page.evaluate(() => window.layoutEditor.state.keymap.layers);
  assert.deepEqual(copied[5], copied[1]);
  assert.equal(await page.evaluate(() => window.layoutEditor.state.layer), 5);
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");
  assert.equal(await page.locator(".layer-tab").count(), 3);
});

step("shift/ctrl-click, Ctrl+A and Esc build and clear a multi-selection", async (page) => {
  await loadDemoKeymap(page);
  await page.keyboard.press("0");
  await page.click('.key[data-index="15"]');
  await page.click('.key[data-index="16"]', { modifiers: ["Shift"] });
  await page.click('.key[data-index="17"]', { modifiers: ["Control"] });
  assert.deepEqual(await selection(page), [15, 16, 17]);
  assert.equal(await page.locator(".key.selected").count(), 3);
  assert.match(await page.locator("#editor h2").textContent(), /3 keys selected/);
  await page.click('.key[data-index="16"]', { modifiers: ["Shift"] });
  assert.deepEqual(await selection(page), [15, 17]);
  await page.keyboard.press("Control+a");
  assert.equal((await selection(page)).length, 72);
  await page.keyboard.press("Escape");
  assert.deepEqual(await selection(page), []);
});

step("dragging on empty board space draws a selection box", async (page) => {
  const wrap = await page.locator(".board-wrap").boundingBox();
  const target = await page.locator('.key[data-index="16"]').boundingBox();
  await page.mouse.move(wrap.x + 3, wrap.y + 3);
  await page.mouse.down();
  await page.mouse.move(wrap.x + 40, wrap.y + 40, { steps: 3 });
  await page.waitForSelector(".marquee");
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 5 });
  await page.mouse.up();
  const chosen = await selection(page);
  for (const index of [0, 1, 14, 15, 16]) assert.ok(chosen.includes(index), `key ${index} in ${chosen}`);
  for (const index of [17, 30, 60]) assert.equal(chosen.includes(index), false, `key ${index} not selected`);
  assert.equal(await page.locator(".marquee").count(), 0);
  await page.mouse.click(wrap.x + 3, wrap.y + 3);
  assert.deepEqual(await selection(page), [], "clicking empty space clears the selection");
});

step("Delete on a multi-selection clears all keys in one undo step, assign sets them all", async (page) => {
  await page.click('.key[data-index="15"]');
  await page.click('.key[data-index="16"]', { modifiers: ["Shift"] });
  await page.click('.key[data-index="29"]', { modifiers: ["Shift"] });
  await page.keyboard.press("Delete");
  const cleared = await page.evaluate(() => window.layoutEditor.state.keymap.layers[0]);
  assert.deepEqual([cleared[15], cleared[16], cleared[29]], ["KC_TRANSPARENT", "KC_TRANSPARENT", "KC_TRANSPARENT"]);
  await page.keyboard.press("Control+z");
  assert.equal(await keyText(page, 15), "Q");
  assert.equal(await keyText(page, 16), "W");
  await page.click('#editor .picker button[title="KC_X"]');
  const assigned = await page.evaluate(() => window.layoutEditor.state.keymap.layers[0]);
  assert.deepEqual([assigned[15], assigned[16], assigned[29]], ["KC_X", "KC_X", "KC_X"]);
  await page.click("#editor .quiet >> text=Block");
  assert.equal(await page.evaluate(() => window.layoutEditor.state.keymap.layers[0][16]), "KC_NO");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  assert.equal(await keyText(page, 29), "A");
});

step("dragging a selected key moves the whole group, displaced keys fill the gap", async (page) => {
  await loadDemoKeymap(page);
  await page.click('.key[data-index="15"]');
  await page.click('.key[data-index="16"]', { modifiers: ["Shift"] });
  await page.dragAndDrop('.key[data-index="15"]', '.key[data-index="16"]');
  assert.deepEqual([await keyText(page, 15), await keyText(page, 16), await keyText(page, 17)], ["E", "Q", "W"]);
  assert.deepEqual(await selection(page), [16, 17], "the selection follows the keys");
  await page.keyboard.press("Control+z");
  assert.deepEqual([await keyText(page, 15), await keyText(page, 16), await keyText(page, 17)], ["Q", "W", "E"]);
  await page.keyboard.press("Escape");
  await page.click('.key[data-index="12"]');
  await page.click('.key[data-index="13"]', { modifiers: ["Shift"] });
  await page.dragAndDrop('.key[data-index="12"]', '.key[data-index="13"]');
  await page.waitForSelector(".toast >> text=Can't move the selection");
  assert.equal(await keyText(page, 12), "0", "refused move changes nothing");
  await page.keyboard.press("Escape");
});

async function ledOf(page, index) {
  return page.evaluate((key) => document.querySelector(`.key[data-index="${key}"]`).style.getPropertyValue("--led"), index);
}

async function litCount(page) {
  return page.locator(".board.colors .key.lit").count();
}

async function pickSwatch(page, color) {
  await page.click(`.swatches:not(.used) .swatch[data-color="${color}"]`);
}

step("Colors mode paints keys, multi-selection and eyedropper; undo and redo restore", async (page) => {
  await loadDemoKeymap(page);
  await page.click('#mode-toggle [data-mode="colors"]');
  await page.waitForSelector("#editor .colors-panel");
  assert.equal(await litCount(page), 0, "the demo has no colors yet");
  await pickSwatch(page, "0,255,255");
  await page.click('.key[data-index="15"]');
  await page.click('.key[data-index="16"]');
  assert.equal(await litCount(page), 2);
  assert.equal(await ledOf(page, 15), "#ff0000");
  const source = await page.evaluate(() => window.layoutEditor.state.keymap.source);
  assert.match(source, /ledmap\[\]\[RGB_MATRIX_LED_COUNT\]\[3\]/);
  assert.match(source, /case 0:\s+set_layer_color\(0\);/);
  assert.equal(await keyText(page, 15), "Q", "painting keeps the keys");
  await page.keyboard.press("Control+z");
  assert.equal(await litCount(page), 1);
  await page.keyboard.press("Control+z");
  assert.equal(await litCount(page), 0);
  assert.doesNotMatch(await page.evaluate(() => window.layoutEditor.state.keymap.source), /ledmap/, "undo restores the file without color code");
  await page.keyboard.press("Control+Shift+z");
  await page.keyboard.press("Control+Shift+z");
  assert.equal(await litCount(page), 2);
  for (const index of [29, 30, 31]) await page.click(`.key[data-index="${index}"]`, { modifiers: ["Shift"] });
  assert.match(await page.locator(".paint-target").textContent(), /Painting 4 keys/);
  await pickSwatch(page, "85,255,255");
  assert.equal(await litCount(page), 5);
  assert.equal(await ledOf(page, 30), hsvToHex([85, 255, 255]));
  await page.keyboard.press("Delete");
  assert.equal(await litCount(page), 1, "Delete clears the selected colors");
  await page.click('[data-focus="eyedropper"]');
  await page.click('.key[data-index="15"]');
  assert.equal(await page.locator(".hex-input").inputValue(), "#ff0000", "eyedropper picks the key color");
  assert.equal(await litCount(page), 1, "eyedropper does not paint");
  await page.keyboard.press("Escape");
});

step("smart fill: by key type, keys to a layer, gradient and clear", async (page) => {
  await page.locator("details.by-type summary").click();
  await page.click('[data-focus="by-type-apply"]');
  assert.equal(await ledOf(page, 15), hsvToHex(defaultTypeColors.letter), "letters");
  const keys = await page.evaluate(() => window.layoutEditor.state.keymap.layers[0]);
  assert.equal(await ledOf(page, keys.indexOf("TG(1)")), hsvToHex(hexToHsv(layerColors[1])), "layer keys glow in their target layer color");
  assert.equal(await ledOf(page, keys.indexOf("LT(2, KC_SCLN)")), hsvToHex(hexToHsv(layerColors[2])));
  assert.equal(await page.locator(`.key[data-index="${keys.indexOf("KC_HYPR")}"]`).evaluate((node) => node.classList.contains("lit")), true);
  await page.selectOption('[data-focus="leads-to"]', "2");
  await pickSwatch(page, "0,0,255");
  await page.click('[data-focus="leads-to-apply"]');
  assert.equal(await ledOf(page, keys.indexOf("LT(2, KC_SCLN)")), "#ffffff");
  await page.click('[data-focus="gradient-apply"]');
  assert.equal(await litCount(page), 72);
  assert.notEqual(await ledOf(page, 0), await ledOf(page, 13), "left and right end differ");
  await page.click('[data-focus="clear-colors"]');
  assert.equal(await litCount(page), 0);
  await page.keyboard.press("Control+z");
  assert.equal(await litCount(page), 72);
  await page.click('#mode-toggle [data-mode="keys"]');
  assert.equal(await page.locator(".board.colors").count(), 0);
});

async function readFolderFile(page, name) {
  return page.evaluate(async (fileName) => {
    const root = await navigator.storage.getDirectory();
    const folder = await (await root.getDirectoryHandle("lit")).getDirectoryHandle("source");
    return (await (await folder.getFileHandle(fileName)).getFile()).text();
  }, name);
}

const oryxConfig = "#define FLOW_TAP_TERM 100\n\n#undef RGB_MATRIX_TIMEOUT\n#define RGB_MATRIX_TIMEOUT 900000\n\n#undef ENABLE_RGB_MATRIX_SPLASH\n#undef ENABLE_RGB_MATRIX_DIGITAL_RAIN\n";

step("Lighting dialog writes config.h and a ripple block, the build picks both up", async (page) => {
  await page.evaluate(async (config) => {
    const root = await navigator.storage.getDirectory();
    const folder = await (await root.getDirectoryHandle("lit", { create: true })).getDirectoryHandle("source", { create: true });
    for (const [name, text] of [["keymap.c", await (await fetch("demo/keymap.c")).text()], ["config.h", config]]) {
      const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
      await writable.write(text);
      await writable.close();
    }
    await window.layoutEditor.attachFolder(await root.getDirectoryHandle("lit"));
  }, oryxConfig);
  await page.waitForSelector("#sync.live");
  await openSettings(page);
  await page.click("#open-lighting");
  await page.waitForSelector("#lighting[open] .lighting-preview");
  assert.equal(await page.inputValue("#lighting-timeout"), "15", "reads the timeout from config.h");
  await page.selectOption("#lighting-effect", "SPLASH");
  await page.fill("#lighting-timeout", "5");
  await page.click("#ripple-toggle");
  await page.click('[data-ripple-color="complementary"]');
  await page.click("#lighting-save");
  await page.waitForFunction(() => !document.getElementById("lighting").open);
  const config = await readFolderFile(page, "config.h");
  assert.match(config, /^#define FLOW_TAP_TERM 100\n\n#undef RGB_MATRIX_TIMEOUT\n#define RGB_MATRIX_TIMEOUT 300000\n/);
  assert.doesNotMatch(config, /#undef ENABLE_RGB_MATRIX_SPLASH/);
  assert.match(config, /#undef ENABLE_RGB_MATRIX_DIGITAL_RAIN/);
  assert.match(config, /#define RGB_MATRIX_DEFAULT_MODE RGB_MATRIX_SPLASH/);
  assert.match(config, /#define RGB_MATRIX_KEYPRESSES/);
  await page.waitForFunction(() => /layout_editor_lighting\(\);/.test(window.layoutEditor.state.keymap.source));
  await page.waitForTimeout(300);
  const keymap = await readFolderFile(page, "keymap.c");
  assert.match(keymap, /layout-editor: lighting begin[\s\S]*LAYOUT_EDITOR_RIPPLE_COLOR 1[\s\S]*layout-editor: lighting end/);
  await page.waitForFunction(() => window.mockBuilds.some((build) => build.files["config.h"]?.includes("RGB_MATRIX_SPLASH") && build.files["keymap.c"].includes("layout_editor_ripple")), null, { timeout: 8000 });
  await openSettings(page);
  await page.click("#open-lighting");
  await page.waitForSelector("#lighting[open]");
  assert.equal(await page.inputValue("#lighting-effect"), "SPLASH", "settings are read back");
  assert.equal(await page.getAttribute("#ripple-toggle", "aria-checked"), "true");
  await page.click('[data-ripple-color="white"]');
  await page.locator(".lighting-preview .led-key >> nth=32").click();
  await page.waitForFunction(() => [...document.querySelectorAll(".lighting-preview .led-key")].some((rect) => {
    const channels = (rect.style.fill.match(/\d+/g) ?? []).map(Number);
    return channels.length === 3 && Math.min(...channels) > 100 && Math.max(...channels) - Math.min(...channels) < 40;
  }), null, { polling: "raf", timeout: 3000 });
  await page.click("#lighting [data-close]");
});

step("Colors mode previews the ripple on the board; undo removes the ripple block", async (page) => {
  await page.keyboard.press("c");
  await page.waitForSelector(".board.colors");
  await page.click('.key[data-index="32"]');
  await page.waitForFunction(() => document.querySelector(".board.rippling") && [...document.querySelectorAll(".board .key")].some((key) => Number(key.style.getPropertyValue("--ripple")) > 0.2), null, { polling: "raf", timeout: 3000 });
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(400);
  assert.doesNotMatch(await readFolderFile(page, "keymap.c"), /layout-editor/, "undo removes the generated block byte for byte");
  await page.keyboard.press("c");
  await page.waitForSelector(".board:not(.colors)");
});

step("theme toggle switches theme and remembers it", async (page) => {
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  await openSettings(page);
  await page.click("#theme-toggle");
  assert.equal(await page.locator("#settings-menu:popover-open").count(), 1, "the theme switch keeps the menu open");
  const after = await page.evaluate(() => document.documentElement.dataset.theme);
  assert.notEqual(after, before);
  assert.equal(await page.evaluate(() => localStorage.getItem("theme")), after);
  await page.reload();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), after);
  await openSettings(page);
  await page.click("#theme-toggle");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), before);
});

async function main() {
  mkdirSync(outputDir, { recursive: true });
  const server = await startServer();
  const browser = await chromium.launch({ executablePath: browserPath });
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, acceptDownloads: true });
  await page.addInitScript({ path: `${root}tests/usb-mock.js` });
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => message.type() === "error" && pageErrors.push(message.text()));
  await page.goto(`http://127.0.0.1:${port}/`);
  if (process.env.E2E_DEBUG) {
    page.on("console", (message) => console.log("     console:", message.text().slice(0, 600)));
    await page.evaluate(() => {
      const original = HTMLDialogElement.prototype.showModal;
      HTMLDialogElement.prototype.showModal = function showModalTraced() {
        console.log(`showModal ${this.id} ${new Error().stack}`);
        return original.call(this);
      };
    });
  }
  let failed = 0;
  for (const { name, action } of steps.slice(0, Number(process.env.E2E_STEPS ?? steps.length))) {
    try {
      await action(page);
      console.log(`ok   ${name}`);
      if (process.env.E2E_DEBUG) console.log("     open dialogs:", await page.evaluate(() => [...document.querySelectorAll("dialog[open]")].map((dialog) => dialog.id).join(",") + " focus=" + document.activeElement?.outerHTML.slice(0, 120)));
    } catch (error) {
      failed += 1;
      await page.screenshot({ path: `${outputDir}/failed-${failed}.png` }).catch(() => undefined);
      console.log(`FAIL ${name}\n     ${error.message.split("\n").join("\n     ")}`);
    }
  }
  await page.click('.layer-tab >> nth=0').catch(() => undefined);
  await page.screenshot({ path: `${outputDir}/editor.png`, fullPage: true });
  if (pageErrors.length) {
    failed += 1;
    console.log(`FAIL page errors:\n     ${pageErrors.join("\n     ")}`);
  }
  await browser.close();
  server.kill();
  console.log(failed ? `${failed} failed` : "all passed");
  process.exit(failed ? 1 : 0);
}

main();
