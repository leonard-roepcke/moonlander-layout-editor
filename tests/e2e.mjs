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

async function main() {
  mkdirSync(outputDir, { recursive: true });
  const server = await startServer();
  const browser = await chromium.launch({ executablePath: browserPath });
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, acceptDownloads: true });
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => message.type() === "error" && pageErrors.push(message.text()));
  await page.goto(`http://127.0.0.1:${port}/`);
  let failed = 0;
  for (const { name, action } of steps) {
    try {
      await action(page);
      console.log(`ok   ${name}`);
    } catch (error) {
      failed += 1;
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
