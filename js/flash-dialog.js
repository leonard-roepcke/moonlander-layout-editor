import { bootloaderFor, flashFirmware, knownBootloaders, requestBootloader, usbFlashingSupported } from "./flasher.js";
import { describeKeycode, parseKeycode } from "./keycode.js";
import { keyPlaceName } from "./geometry.js";
import { layerColor } from "./board.js";
import { boardMarkup } from "./board-svg.js";
import { layerReferences } from "./layer-info.js";
import { element, icon } from "./ui.js";
import { helperRunning, rememberRevision, rememberedRevision } from "./autobuild.js";

const grantedKey = "moonlanderUsbGranted";
const installCommand = "~/documents/programming/moonlander-layout-editor/tools/install-helper.sh";
const ringLength = 289;
const copiedDuration = 1600;
const phaseSpans = { erasing: [0, 0.25], writing: [0.25, 0.95], restarting: [0.95, 1], done: [1, 1] };

const run = { phase: "idle", compile: "waiting", compileSeconds: 0, device: "waiting", progress: null, error: null, log: "", revision: null, startedAt: 0, finishedAt: 0 };

function escapeText(text) {
  return text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
}

function resetLocation(keymap) {
  return keymap?.layers.flatMap((keys, layer) => keys.map((key, index) => ({ key, layer, index }))).find(({ key }) => describeKeycode(key).tap === "Reset") ?? null;
}

function layerKeyFor(keymap, layer) {
  if (layer === 0) return null;
  return layerReferences(keymap, layer).find((reference) => reference.onLayer === 0) ?? null;
}

function resetCells(reset, layerKey) {
  const cells = Array.from({ length: 72 }, () => ({ kind: "plain" }));
  if (layerKey) cells[layerKey.index] = { kind: "layer", color: layerColor(reset.layer), label: escapeText(describeKeycode(layerKey.code).tap.slice(0, 5)) };
  if (reset) cells[reset.index] = { kind: "reset", label: "Reset" };
  return cells;
}

function layerKeyVerb(layerKey) {
  const node = parseKeycode(layerKey.code);
  return node.kind === "layertap" || node.fn === "MO" ? "Hold" : "Tap";
}

function resetInstruction(keymap) {
  const reset = resetLocation(keymap);
  if (!reset) return { headline: "Press the reset button", sub: "Use a paperclip on the small hole next to the USB port. The LEDs go dark.", cells: resetCells(null, null) };
  const layerKey = layerKeyFor(keymap, reset.layer);
  const place = keyPlaceName(reset.index).toLowerCase();
  const sub = layerKey
    ? `${layerKeyVerb(layerKey)} ${describeKeycode(layerKey.code).tap} for layer ${reset.layer}, then press Reset (${place}). The LEDs go dark when it worked.`
    : `The highlighted key${reset.layer ? ` on layer ${reset.layer}` : ""} (${place}). The LEDs go dark when it worked.`;
  return { headline: "Press your Reset key", sub, cells: resetCells(reset, layerKey) };
}

function waitForBootloader() {
  return new Promise((resolve) => {
    const onConnect = (event) => {
      if (!bootloaderFor(event.device)) return;
      navigator.usb.removeEventListener("connect", onConnect);
      resolve(event.device);
    };
    navigator.usb.addEventListener("connect", onConnect);
    knownBootloaders().then(([device]) => {
      if (!device) return;
      navigator.usb.removeEventListener("connect", onConnect);
      resolve(device);
    });
  });
}

function chooseBootloader() {
  return requestBootloader().then((device) => {
    localStorage.setItem(grantedKey, "1");
    return device;
  });
}

function percent() {
  if (!run.progress) return 0;
  const [from, to] = phaseSpans[run.progress.phase] ?? [0, 1];
  return Math.round((from + ((to - from) * run.progress.done) / run.progress.total) * 100);
}

function compileTrack() {
  if (run.compile === "running") return { state: "running", detail: `${run.compileSeconds}s` };
  if (run.compile === "done") return { state: "done", detail: "Firmware ready" };
  if (run.compile === "error") return { state: "error", detail: "Failed" };
  return { state: "waiting", detail: run.revision ? "Queued" : "After reset" };
}

function flashTrack() {
  if (run.phase === "done") return { state: "done", detail: "Done" };
  if (run.phase === "flashing") return { state: "running", detail: `${percent()}%` };
  if (run.phase === "error" && run.progress) return { state: "error", detail: "Failed" };
  return { state: "waiting", detail: "" };
}

function trackSteps() {
  const device = run.device === "done" ? { state: "done", detail: "Connected" } : { state: run.device === "running" ? "running" : "waiting", detail: run.device === "running" ? "Waiting" : "" };
  return [["compile", "Compile", compileTrack()], ["reset", "Reset", device], ["flash", "Flash", flashTrack()]];
}

function ringMarkup(kind) {
  const glyphs = { spin: "", progress: "", done: '<path class="ring-glyph" d="M38 51.5l8.5 8.5L63 43.5"/>', error: '<path class="ring-glyph" d="M50 36v18M50 63v.5"/>' };
  return `<svg class="ring ${kind}" viewBox="0 0 100 100" aria-hidden="true"><circle class="ring-track" cx="50" cy="50" r="46"/><circle class="ring-fill" cx="50" cy="50" r="46" pathLength="${ringLength}"/>${glyphs[kind]}</svg>`;
}

function badgeMarkup(name) {
  return `<span class="flash-badge"><svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg></span>`;
}

function phaseLabel() {
  return { erasing: "Erasing", writing: "Writing firmware", restarting: "Restarting", done: "Finishing" }[run.progress?.phase] ?? "Starting";
}

function compileErrorLine() {
  return run.log.split("\n").find((line) => /error:/i.test(line))?.trim() ?? "";
}

function elapsedText() {
  const seconds = Math.max(1, Math.round((run.finishedAt - run.startedAt) / 1000));
  return `Took ${seconds}s`;
}

function errorScreen() {
  const compileFailed = run.compile === "error";
  return {
    name: "error",
    visual: { key: "error", markup: () => ringMarkup("error") },
    headline: compileFailed ? "Your layout doesn't compile" : "Flashing didn't finish",
    sub: compileFailed ? "The compiler stopped with this error. Fix the key in the editor, then try again." : run.error,
    extra: "error",
  };
}

function screenFor(keymap) {
  if (!usbFlashingSupported) return { name: "unsupported", visual: { key: "unsupported", markup: () => badgeMarkup("ban") }, headline: "This browser can't flash", sub: "Flashing over USB needs a Chromium-based browser (Chrome, Chromium, Edge, Brave).", extra: "none", hideTrack: true };
  if (run.phase === "needHelper") return { name: "helper", visual: { key: "helper", markup: () => badgeMarkup("terminal") }, headline: "Start the build helper", sub: "It's the small local program that compiles your layout. Run this once in a terminal; after that it starts by itself at login.", extra: "helper", hideTrack: true };
  if (run.phase === "error") return errorScreen();
  if (run.phase === "done") return { name: "done", visual: { key: "done", markup: () => ringMarkup("done") }, headline: "Your layout is live", sub: `Done. Your new layout is on the keyboard. ${elapsedText()}.`, extra: "done" };
  if (run.phase === "flashing") return { name: "flashing", visual: { key: "progress", markup: () => ringMarkup("progress") }, headline: `${phaseLabel()} · ${percent()}%`, sub: "Keep the keyboard plugged in.", extra: "none" };
  if (run.device === "done") return { name: "compiling", visual: { key: "spin", markup: () => ringMarkup("spin") }, headline: `Compiling… ${run.compileSeconds}s`, sub: "Keyboard connected. Flashing starts as soon as the firmware is ready.", extra: "none" };
  const instruction = resetInstruction(keymap);
  return { name: "reset", visual: { key: `reset:${instruction.sub}`, markup: () => boardMarkup(instruction.cells, { className: "reset-board", keyClass: "reset", label: "Keyboard with the reset key highlighted" }) }, headline: instruction.headline, sub: instruction.sub, extra: "reset" };
}

function trackNode() {
  return element("ol", { className: "flash-track" }, ["compile", "reset", "flash"].map((step) => {
    const item = element("li", { className: "track-step" }, [element("span", { className: "track-dot" }), element("span", { className: "track-label" }), element("span", { className: "track-detail" })]);
    item.dataset.step = step;
    return item;
  }));
}

function ensureLayout(body) {
  if (body.querySelector(".flash-stage")) return body.querySelector(".flash-stage");
  const stage = element("div", { className: "flash-stage" }, [
    trackNode(),
    element("div", { className: "flash-visual" }),
    element("div", { className: "flash-copy" }, [element("h3", { className: "flash-headline" }), element("p", { className: "flash-sub" })]),
    element("div", { className: "flash-extra" }),
  ]);
  body.replaceChildren(stage);
  return stage;
}

function updateTrack(stage, hidden) {
  const track = stage.querySelector(".flash-track");
  track.hidden = hidden;
  trackSteps().forEach(([step, label, { state, detail }]) => {
    const item = track.querySelector(`[data-step="${step}"]`);
    item.className = `track-step ${state}`;
    item.querySelector(".track-label").textContent = label;
    item.querySelector(".track-detail").textContent = detail;
  });
}

function updateVisual(stage, visual) {
  const holder = stage.querySelector(".flash-visual");
  holder.style.setProperty("--progress", String(percent() / 100));
  holder.style.setProperty("--percent", String(percent()));
  if (holder.dataset.key === visual.key) return;
  holder.dataset.key = visual.key;
  holder.innerHTML = visual.markup();
}

function copyButton() {
  const label = element("span", { textContent: "Copy" });
  const button = element("button", { type: "button", className: "copy-button" }, [icon("copy"), label]);
  button.addEventListener("click", async () => {
    await navigator.clipboard.writeText(installCommand).catch(() => undefined);
    label.textContent = "Copied";
    button.classList.add("copied");
    setTimeout(() => {
      label.textContent = "Copy";
      button.classList.remove("copied");
    }, copiedDuration);
  });
  return button;
}

function primaryButton(iconName, label, onClick) {
  const button = element("button", { type: "button", className: "primary large" }, [icon(iconName), element("span", { textContent: label })]);
  button.addEventListener("click", onClick);
  return button;
}

function closeButton(dialog) {
  const button = element("button", { type: "button", className: "large ghost" }, [element("span", { textContent: "Close" })]);
  button.addEventListener("click", () => dialog.close());
  return button;
}

function errorExtra(actions) {
  const line = compileErrorLine();
  const summary = element("summary", {}, [icon("terminal"), element("span", { textContent: "Compiler output" })]);
  const log = run.log ? element("details", { className: "flash-log" }, [summary, element("pre", { className: "assist-log", textContent: run.log })]) : null;
  return [
    run.compile === "error" ? element("p", { className: "flash-error", textContent: line || run.error }) : null,
    log,
    element("div", { className: "flash-actions" }, [primaryButton("zap", "Try again", actions.start)]),
  ];
}

function extraNodes(kind, actions, dialog) {
  if (kind === "helper") return [element("div", { className: "assist-command" }, [element("code", { textContent: installCommand }), copyButton()]), element("div", { className: "flash-actions" }, [primaryButton("zap", "Try again", actions.start)])];
  if (kind === "error") return errorExtra(actions);
  if (kind === "done") return [element("div", { className: "flash-actions" }, [closeButton(dialog), primaryButton("zap", "Flash again", actions.start)])];
  if (kind === "reset" && localStorage.getItem(grantedKey)) return [chooserFallback(actions.choose)];
  return [];
}

function chooserFallback(onChoose) {
  const button = element("button", { type: "button", className: "link-button", textContent: "Keyboard not detected? Pick it manually" });
  button.addEventListener("click", onChoose);
  return button;
}

function updateExtra(stage, screen, actions, dialog) {
  const holder = stage.querySelector(".flash-extra");
  const key = `${screen.extra}:${run.error ?? ""}`;
  if (holder.dataset.key === key) return;
  holder.dataset.key = key;
  holder.replaceChildren(...extraNodes(screen.extra, actions, dialog).filter(Boolean));
}

function renderInto(body, dialog, keymap, actions) {
  const screen = screenFor(keymap);
  const stage = ensureLayout(body);
  stage.dataset.screen = screen.name;
  updateTrack(stage, Boolean(screen.hideTrack));
  updateVisual(stage, screen.visual);
  stage.querySelector(".flash-headline").textContent = screen.headline;
  stage.querySelector(".flash-sub").textContent = screen.sub;
  updateExtra(stage, screen, actions, dialog);
}

function resetRun() {
  Object.assign(run, { phase: "running", compile: "waiting", compileSeconds: 0, device: "running", progress: null, error: null, log: "", revision: rememberedRevision(), startedAt: Date.now(), finishedAt: 0 });
}

async function flashFlow(builder, devicePromise) {
  const startCompile = (revision) => {
    run.revision = revision;
    run.compile = "running";
    const started = Date.now();
    const timer = setInterval(() => {
      run.compileSeconds = Math.round((Date.now() - started) / 1000);
      run.onChange();
    }, 1000);
    run.onChange();
    return builder.binaryFor(revision).then((binary) => {
      run.compile = "done";
      run.onChange();
      return binary;
    }).finally(() => clearInterval(timer));
  };
  let binaryPromise = run.revision ? startCompile(run.revision) : null;
  binaryPromise?.catch(() => undefined);
  const device = await (binaryPromise ? Promise.race([devicePromise, binaryPromise.then(() => devicePromise)]) : devicePromise);
  const revision = bootloaderFor(device).revision;
  rememberRevision(revision);
  run.device = "done";
  run.onChange();
  if (revision !== run.revision || !binaryPromise) binaryPromise = startCompile(revision);
  const binary = await binaryPromise;
  run.phase = "flashing";
  await flashFirmware(device, binary, (progress) => {
    run.progress = progress;
    run.onChange();
  });
  run.phase = "done";
  run.finishedAt = Date.now();
}

function failRun(error) {
  run.phase = "error";
  if (run.compile === "running") run.compile = "error";
  if (error.compileError) run.compile = "error";
  if (run.device === "running") run.device = "waiting";
  run.error = error.message;
  run.log = error.log ?? "";
}

export function createFlashDialog({ dialog, body, builder, getKeymap }) {
  const render = () => {
    renderInto(body, dialog, getKeymap(), { start: () => start(), choose: () => choose() });
    dialog.dataset.screen = body.querySelector(".flash-stage").dataset.screen;
  };
  run.onChange = () => dialog.open && render();
  let deviceRequest = Promise.withResolvers();

  async function execute() {
    try {
      await flashFlow(builder, deviceRequest.promise);
    } catch (error) {
      failRun(error.name === "NotFoundError" ? new Error("No keyboard was picked. Put it into reset mode and try again.") : error);
    }
    render();
  }

  function choose() {
    chooseBootloader().then(deviceRequest.resolve, () => undefined);
  }

  async function start() {
    if (!dialog.open) dialog.showModal();
    if (run.phase === "running" || run.phase === "flashing") return render();
    if (!usbFlashingSupported) return render();
    resetRun();
    deviceRequest = Promise.withResolvers();
    if (localStorage.getItem(grantedKey)) waitForBootloader().then(deviceRequest.resolve);
    else chooseBootloader().then(deviceRequest.resolve, deviceRequest.reject);
    deviceRequest.promise.catch(() => undefined);
    render();
    if (!(await helperRunning())) {
      run.phase = "needHelper";
      return render();
    }
    execute();
  }

  dialog.addEventListener("cancel", (event) => (run.phase === "flashing" ? event.preventDefault() : undefined));
  return { open: start };
}
