import { bootloaderFor, flashFirmware, knownBootloaders, requestBootloader, usbFlashingSupported } from "./flasher.js";
import { describeKeycode } from "./keycode.js";
import { element, icon } from "./ui.js";

const helperUrl = "http://127.0.0.1:7654";
const revisionKey = "moonlanderRevision";
const grantedKey = "moonlanderUsbGranted";
const installCommand = "~/documents/programming/moonlander-layout-editor/tools/install-helper.sh";

const run = { phase: "idle", compile: "waiting", compileSeconds: 0, device: "waiting", progress: null, error: null, log: "", revision: null };

function resetKeyHint(keymap) {
  const location = keymap?.layers.flatMap((keys, layer) => keys.map((key, index) => ({ key, layer, index }))).find(({ key }) => describeKeycode(key).tap === "Reset");
  return location ? `Press your Reset key (layer ${location.layer}, key #${location.index})` : "Press the reset button on the keyboard with a paperclip";
}

async function helperRunning() {
  try {
    const response = await fetch(`${helperUrl}/health`, { signal: AbortSignal.timeout(2500) });
    return response.ok;
  } catch {
    return false;
  }
}

async function compile(files, revision) {
  const started = Date.now();
  const timer = setInterval(() => {
    run.compileSeconds = Math.round((Date.now() - started) / 1000);
    run.onChange();
  }, 1000);
  try {
    const response = await fetch(`${helperUrl}/build`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ revision, files }) });
    if (response.ok) return new Uint8Array(await response.arrayBuffer());
    const failure = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
    throw Object.assign(new Error(failure.error), { log: failure.log ?? "" });
  } finally {
    clearInterval(timer);
  }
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

function stepRow(state, title, detail) {
  const marks = { waiting: "", running: "", done: "✓", error: "!" };
  return element("li", { className: `assist-step ${state}` }, [
    element("span", { className: "assist-mark", textContent: marks[state] }),
    element("div", {}, [element("strong", { textContent: title }), detail ? element("p", { textContent: detail }) : null]),
  ]);
}

function compileDetail() {
  if (run.compile === "running") return `Compiling for ${run.revision === "reva" ? "rev A" : "rev B"}… ${run.compileSeconds}s`;
  if (run.compile === "done") return "Firmware ready";
  if (run.compile === "error") return "Your layout did not compile";
  return run.revision ? "" : "Starts as soon as the keyboard is in reset mode (first time only)";
}

function progressDetail() {
  if (!run.progress) return "";
  return `${run.progress.phase === "erasing" ? "Erasing" : run.progress.phase === "writing" ? "Writing" : "Restarting"} · ${Math.round((run.progress.done / run.progress.total) * 100)}%`;
}

function helperMissingView(onRetry) {
  const command = element("code", { textContent: installCommand });
  const copy = element("button", { textContent: "Copy" });
  copy.addEventListener("click", () => navigator.clipboard.writeText(installCommand));
  const retry = element("button", { className: "primary", textContent: "Try again" });
  retry.addEventListener("click", onRetry);
  return element("div", { className: "assist-help" }, [
    element("p", { textContent: "The build helper isn't running. It's the small local program that compiles your layout. Run this once in a terminal; after that it starts automatically:" }),
    element("div", { className: "assist-command" }, [command, copy]),
    element("div", { className: "flash-row" }, [retry]),
  ]);
}

function chooserFallback(onChoose) {
  const button = element("button", { className: "link-button", textContent: "Keyboard not detected? Pick it manually" });
  button.addEventListener("click", onChoose);
  return button;
}

function view(keymap, actions) {
  if (!usbFlashingSupported) return [element("p", { className: "flash-error", textContent: "Flashing needs a Chromium-based browser (Chrome, Chromium, Edge, Brave)." })];
  if (run.phase === "needHelper") return [helperMissingView(actions.start)];
  const deviceDetail = run.device === "done" ? "Keyboard connected" : `${resetKeyHint(keymap)}. The LEDs go dark.`;
  const steps = element("ol", { className: "assist-steps" }, [
    stepRow(run.compile, "Compile", compileDetail()),
    stepRow(run.device, "Reset mode", run.device === "waiting" || run.device === "running" ? deviceDetail : "Keyboard connected"),
    stepRow(run.phase === "done" ? "done" : run.phase === "flashing" ? "running" : run.phase === "error" && run.progress ? "error" : "waiting", "Flash", run.phase === "done" ? "Done. Your new layout is on the keyboard." : progressDetail()),
  ]);
  const bar = run.progress && element("div", { className: "flash-progress" }, [element("span", { className: "flash-progress-fill" })]);
  if (bar) bar.firstChild.style.width = `${Math.round((run.progress.done / run.progress.total) * 100)}%`;
  const error = run.error && element("div", { className: "assist-error" }, [element("p", { className: "flash-error", textContent: run.error }), run.log ? element("pre", { className: "assist-log", textContent: run.log }) : null]);
  const again = (run.phase === "error" || run.phase === "done") ? element("button", { className: "primary large" }, [icon("zap"), element("span", { textContent: run.phase === "done" ? "Flash again" : "Try again" })]) : null;
  again?.addEventListener("click", actions.start);
  const fallback = run.device === "running" && localStorage.getItem(grantedKey) ? chooserFallback(actions.choose) : null;
  return [steps, bar, error, fallback, again && element("div", { className: "flash-row" }, [again])];
}

function resetRun() {
  Object.assign(run, { phase: "running", compile: "waiting", compileSeconds: 0, device: "running", progress: null, error: null, log: "", revision: localStorage.getItem(revisionKey) });
}

async function flashFlow(getFiles, devicePromise) {
  const filesPromise = getFiles();
  const startCompile = (revision) => {
    run.revision = revision;
    run.compile = "running";
    run.onChange();
    return filesPromise.then((files) => compile(files, revision)).then((binary) => {
      run.compile = "done";
      run.onChange();
      return binary;
    });
  };
  let binaryPromise = run.revision ? startCompile(run.revision) : null;
  binaryPromise?.catch(() => undefined);
  const device = await devicePromise;
  const revision = bootloaderFor(device).revision;
  localStorage.setItem(revisionKey, revision);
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
}

function failRun(error) {
  run.phase = "error";
  if (run.compile === "running") run.compile = "error";
  if (run.device === "running") run.device = "waiting";
  run.error = error.message;
  run.log = error.log ?? "";
}

export function createFlashDialog({ dialog, body, getFiles, getKeymap }) {
  const render = () => body.replaceChildren(...view(getKeymap(), { start: () => start(), choose: () => choose() }).filter(Boolean));
  run.onChange = () => dialog.open && render();
  let deviceRequest = Promise.withResolvers();

  async function execute() {
    try {
      await flashFlow(getFiles, deviceRequest.promise);
    } catch (error) {
      failRun(error.name === "NotFoundError" ? new Error("No keyboard was picked. Put it into reset mode and try again.") : error);
    }
    render();
  }

  function choose() {
    chooseBootloader().then(deviceRequest.resolve, () => undefined);
  }

  async function start() {
    if (run.phase === "running" || run.phase === "flashing") return;
    if (!dialog.open) dialog.showModal();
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
