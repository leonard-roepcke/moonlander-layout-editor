import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";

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

step("layers can be added and removed", async (page) => {
  await page.click("text=+ Layer");
  assert.equal(await page.locator(".layer-tab").count(), 4);
  page.once("dialog", (dialog) => dialog.accept());
  await page.click("text=− Last layer");
  assert.equal(await page.locator(".layer-tab").count(), 3);
});

step("downloaded keymap.c parses and contains edits", async (page) => {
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
  await page.waitForSelector("#status .live");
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

step("flash dialog finds folder firmware and flashes it over (mock) USB", async (page) => {
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const folder = await (await root.getDirectoryHandle("layout")).getDirectoryHandle("zsa_source");
    const firmwareFolder = await folder.getDirectoryHandle("firmware", { create: true });
    const body = Uint8Array.from({ length: 5000 }, (_, i) => (i * 13) & 0xff);
    const suffix = new Uint8Array([0xff, 0xff, 0x03, 0x20, 0x97, 0x32, 0x00, 0x01, 0x55, 0x46, 0x44, 16, 0, 0, 0, 0]);
    const writable = await (await firmwareFolder.getFileHandle("moonlander_revb.bin", { create: true })).createWritable();
    await writable.write(new Blob([body, suffix]));
    await writable.close();
  });
  await page.click("#open-flash");
  await page.waitForSelector(".flash-file.chosen");
  assert.match(await page.locator(".flash-file.chosen").textContent(), /moonlander_revb\.bin.*rev B/);
  await page.waitForSelector("text=is connected and ready");
  await page.click(".flash-body button.primary.large");
  await page.waitForSelector(".flash-ok >> text=Flashed", { timeout: 10000 }).catch(async (error) => {
    const text = await page.locator(".flash-body").textContent();
    await page.evaluate(() => document.getElementById("flash").close());
    throw new Error(`${error.message.split("\n")[0]} | dialog: ${text}`);
  });
  const verified = await page.evaluate(() => {
    const flash = window.mockUsbFlash;
    return Array.from({ length: 5000 }, (_, i) => flash.get(0x08002000 + i) === ((i * 13) & 0xff)).every(Boolean) && window.mockUsbLeft === true;
  });
  assert.equal(verified, true);
  await page.screenshot({ path: `${outputDir}/flash.png` });
  await page.click("#flash [data-close]");
  assert.equal(await page.locator("#flash[open]").count(), 0);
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

step("theme toggle switches theme and remembers it", async (page) => {
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.click("#theme-toggle");
  const after = await page.evaluate(() => document.documentElement.dataset.theme);
  assert.notEqual(after, before);
  assert.equal(await page.evaluate(() => localStorage.getItem("theme")), after);
  await page.reload();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), after);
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
