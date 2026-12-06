import { bootloaderFor, flashFirmware, knownBootloaders, requestBootloader, revisionOfFirmware, usbFlashingSupported } from "./flasher.js";
import { describeKeycode } from "./keycode.js";
import { element, icon } from "./ui.js";

const revisionNames = { reva: "rev A", revb: "rev B", unknown: "unknown board" };
const phaseLabels = { erasing: "Erasing", writing: "Writing", restarting: "Restarting keyboard", done: "Done" };

const flash = { candidates: [], chosen: null, device: null, progress: null, result: null, busy: false, keymapModified: 0 };

function relativeTime(timestamp) {
  const minutes = Math.round((Date.now() - timestamp) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h ago`;
  return new Date(timestamp).toLocaleDateString();
}

async function candidateFrom(path, file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { path, bytes, modified: file.lastModified, revision: revisionOfFirmware(bytes) ?? "unknown" };
}

function matchingCandidate() {
  const bootloader = flash.device && bootloaderFor(flash.device);
  if (!bootloader) return flash.chosen;
  const matching = flash.candidates.filter((candidate) => candidate.revision === bootloader.revision).sort((first, second) => second.modified - first.modified);
  return flash.chosen?.revision === bootloader.revision ? flash.chosen : matching[0] ?? flash.chosen;
}

function resetKeyHint(keymap) {
  if (!keymap) return "";
  const location = keymap.layers.flatMap((keys, layer) => keys.map((key, index) => ({ key, layer, index }))).find(({ key }) => describeKeycode(key).tap === "Reset");
  return location ? ` or press your Reset key (layer ${location.layer}, key #${location.index})` : "";
}

function section(number, title, done, children) {
  return element("section", { className: `flash-step${done ? " done" : ""}` }, [
    element("div", { className: "flash-step-head" }, [element("span", { className: "flash-step-number", textContent: done ? "✓" : String(number) }), element("h3", { textContent: title })]),
    ...children,
  ]);
}

function candidateRow(candidate, rerender) {
  const stale = flash.keymapModified && candidate.modified < flash.keymapModified;
  const input = element("input", { type: "radio", name: "firmware", checked: candidate === flash.chosen });
  input.addEventListener("change", () => {
    flash.chosen = candidate;
    rerender();
  });
  return element("label", { className: `flash-file${candidate === flash.chosen ? " chosen" : ""}` }, [
    input,
    element("span", { className: "flash-file-name", textContent: candidate.path }),
    element("span", { className: `flash-badge ${candidate.revision}`, textContent: revisionNames[candidate.revision] }),
    element("span", { className: "flash-file-time", textContent: relativeTime(candidate.modified) }),
    stale ? element("span", { className: "flash-warning", textContent: "older than your last edit to keymap.c, rebuild first" }) : null,
  ]);
}

function firmwareSection(rerender) {
  const picker = element("input", { type: "file", accept: ".bin", hidden: true });
  picker.addEventListener("change", async () => {
    const file = picker.files[0];
    if (!file) return;
    const candidate = await candidateFrom(file.name, file);
    flash.candidates = [candidate, ...flash.candidates];
    flash.chosen = candidate;
    rerender();
  });
  const choose = element("button", { textContent: "Choose .bin…" });
  choose.addEventListener("click", () => picker.click());
  const empty = element("p", { className: "flash-hint", textContent: "No firmware found in the open folder. Build it with tools/build-firmware.sh (it writes to <folder>/firmware), or download a .bin from Oryx." });
  const rows = flash.candidates.map((candidate) => candidateRow(candidate, rerender));
  return section(1, "Firmware", Boolean(flash.chosen), [rows.length ? element("div", { className: "flash-files" }, rows) : empty, element("div", { className: "flash-row" }, [choose, picker])]);
}

function keyboardSection(keymap, rerender) {
  const bootloader = flash.device && bootloaderFor(flash.device);
  if (bootloader) return section(2, "Keyboard", true, [element("p", { className: "flash-ok" }, [icon("check"), element("span", { textContent: `${bootloader.name} is connected and ready.` })])]);
  const connect = element("button", { className: "primary", textContent: "Connect keyboard…" });
  connect.addEventListener("click", async () => {
    try {
      flash.device = await requestBootloader();
      flash.chosen = matchingCandidate();
    } catch (error) {
      if (error.name !== "NotFoundError") flash.result = { ok: false, text: error.message };
    }
    rerender();
  });
  return section(2, "Keyboard", false, [
    element("p", { className: "flash-hint", textContent: `Put the Moonlander into reset mode: press the small reset button with a paperclip${resetKeyHint(keymap)}. The LEDs go dark. Then connect it here.` }),
    element("div", { className: "flash-row" }, [connect]),
  ]);
}

function progressView() {
  if (!flash.progress) return null;
  const fraction = flash.progress.total ? flash.progress.done / flash.progress.total : 0;
  const bar = element("div", { className: "flash-progress", role: "progressbar", ariaValueMin: "0", ariaValueMax: "100", ariaValueNow: String(Math.round(fraction * 100)) }, [element("span", { className: "flash-progress-fill" })]);
  bar.firstChild.style.width = `${Math.round(fraction * 100)}%`;
  return element("div", {}, [element("p", { className: "flash-hint", textContent: `${phaseLabels[flash.progress.phase] ?? flash.progress.phase} · ${Math.round(fraction * 100)}%` }), bar]);
}

function mismatch() {
  const bootloader = flash.device && bootloaderFor(flash.device);
  if (!bootloader || !flash.chosen || flash.chosen.revision === bootloader.revision) return null;
  return `The chosen firmware is for ${revisionNames[flash.chosen.revision]}, but the keyboard is ${revisionNames[bootloader.revision]}.`;
}

async function runFlash(rerender) {
  flash.busy = true;
  flash.result = null;
  rerender();
  try {
    await flashFirmware(flash.device, flash.chosen.bytes, (progress) => {
      flash.progress = progress;
      rerender();
    });
    flash.result = { ok: true, text: "Flashed. The keyboard restarts with the new layout." };
    flash.device = null;
  } catch (error) {
    flash.result = { ok: false, text: `Flashing failed: ${error.message}. The bootloader is safe; put the keyboard into reset mode again and retry.` };
    flash.device = null;
  }
  flash.busy = false;
  rerender();
}

function flashSection(rerender) {
  const problem = mismatch();
  const button = element("button", { className: "primary large", disabled: flash.busy || !flash.device || !flash.chosen || Boolean(problem) }, [icon("zap"), element("span", { textContent: flash.busy ? "Flashing…" : "Flash keyboard" })]);
  button.addEventListener("click", () => runFlash(rerender));
  const result = flash.result && element("p", { className: flash.result.ok ? "flash-ok" : "flash-error", textContent: flash.result.text });
  return section(3, "Flash", flash.result?.ok, [problem && element("p", { className: "flash-error", textContent: problem }), element("div", { className: "flash-row" }, [button]), progressView(), result]);
}

function unsupportedView() {
  return element("p", { className: "flash-error", textContent: "Flashing needs WebUSB, which only Chromium-based browsers (Chrome, Chromium, Edge, Brave) have." });
}

export function createFlashDialog({ dialog, body, getConnection, getKeymap }) {
  const rerender = () => {
    if (!usbFlashingSupported) return body.replaceChildren(unsupportedView());
    body.replaceChildren(firmwareSection(rerender), keyboardSection(getKeymap(), rerender), flashSection(rerender));
  };

  async function loadFolderFirmware() {
    const connection = getConnection();
    if (!connection) return;
    const found = await Promise.all((await connection.firmwareFiles()).map(({ path, file }) => candidateFrom(path, file)));
    const manual = flash.candidates.filter((candidate) => !found.some((entry) => entry.path === candidate.path));
    flash.candidates = [...found.sort((first, second) => second.modified - first.modified), ...manual];
    flash.keymapModified = await connection.keymapModified();
    if (!flash.candidates.includes(flash.chosen)) flash.chosen = null;
  }

  async function open() {
    if (!flash.busy) {
      flash.progress = null;
      flash.result = null;
    }
    rerender();
    if (!dialog.open) dialog.showModal();
    await loadFolderFirmware().catch(() => undefined);
    const [device] = await knownBootloaders();
    if (device && !flash.device) flash.device = device;
    flash.chosen = matchingCandidate() ?? flash.candidates[0] ?? null;
    rerender();
  }

  if (usbFlashingSupported) {
    navigator.usb.addEventListener("connect", (event) => {
      if (flash.busy || !bootloaderFor(event.device)) return;
      flash.device = event.device;
      flash.chosen = matchingCandidate();
      if (dialog.open) rerender();
    });
    navigator.usb.addEventListener("disconnect", (event) => {
      if (flash.busy || event.device !== flash.device) return;
      flash.device = null;
      if (dialog.open) rerender();
    });
  }
  dialog.addEventListener("cancel", (event) => flash.busy && event.preventDefault());
  return { open };
}
