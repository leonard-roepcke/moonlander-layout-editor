const helperUrl = "http://127.0.0.1:7654";
const revisionKey = "moonlanderRevision";
const debounceDelay = 500;

export const buildRevisions = ["reva", "revb"];

function filesKey(files, revision) {
  return `${revision}\u0000${["keymap.c", "config.h", "rules.mk", "keymap.json"].map((name) => files[name] ?? "").join("\u0000")}`;
}

export async function helperRunning() {
  try {
    const response = await fetch(`${helperUrl}/health`, { signal: AbortSignal.timeout(2500) });
    return response.ok;
  } catch {
    return false;
  }
}

async function compile(files, revision) {
  const response = await fetch(`${helperUrl}/build`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ revision, files }) });
  if (response.ok) return new Uint8Array(await response.arrayBuffer());
  const failure = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
  throw Object.assign(new Error(failure.error), { log: failure.log ?? "", compileError: true });
}

export function rememberedRevision() {
  return localStorage.getItem(revisionKey);
}

export function rememberRevision(revision) {
  localStorage.setItem(revisionKey, revision);
}

export function createAutoBuilder(getFiles) {
  const cache = new Map();
  const listeners = new Set();
  const status = { state: "idle", error: null, log: "" };
  let timer = 0;
  let generation = 0;

  function publish(next) {
    Object.assign(status, next);
    listeners.forEach((listener) => listener({ ...status }));
  }

  function wantedRevisions() {
    const known = rememberedRevision();
    return known ? [known] : buildRevisions;
  }

  function build(files, revision) {
    const key = filesKey(files, revision);
    if (!cache.has(key)) {
      const promise = compile(files, revision);
      cache.set(key, promise);
      if (cache.size > 24) cache.delete(cache.keys().next().value);
      promise.catch(() => cache.delete(key));
    }
    return cache.get(key);
  }

  async function buildNow() {
    const current = ++generation;
    let files;
    try {
      files = await getFiles();
    } catch {
      return publish({ state: "idle" });
    }
    publish({ state: "building", error: null, log: "" });
    try {
      for (const revision of wantedRevisions()) await build(files, revision);
      if (current === generation) publish({ state: "ready" });
    } catch (error) {
      if (current !== generation) return;
      const offline = !error.compileError;
      publish({ state: offline ? "offline" : "error", error: offline ? "Build helper not running" : error.message, log: error.log ?? "" });
    }
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(buildNow, debounceDelay);
  }

  async function binaryFor(revision) {
    return build(await getFiles(), revision);
  }

  function subscribe(listener) {
    listeners.add(listener);
    listener({ ...status });
    return () => listeners.delete(listener);
  }

  return { schedule, binaryFor, subscribe, status: () => ({ ...status }) };
}
