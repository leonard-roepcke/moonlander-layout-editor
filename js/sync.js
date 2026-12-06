const pollInterval = 700;
const databaseName = "moonlander-layout-editor";

export const folderSyncSupported = typeof window !== "undefined" && "showDirectoryPicker" in window;

async function findKeymapFile(directory, path = [], depth = 0) {
  const subdirectories = [];
  for await (const entry of directory.values()) {
    if (entry.kind === "file" && entry.name === "keymap.c") return { handle: entry, directory, path: [...path, entry.name].join("/") };
    if (entry.kind === "directory" && !entry.name.startsWith(".")) subdirectories.push(entry);
  }
  if (depth >= 3) return null;
  for (const subdirectory of subdirectories) {
    const found = await findKeymapFile(subdirectory, [...path, subdirectory.name], depth + 1);
    if (found) return found;
  }
  return null;
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("handles");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function storeRequest(mode, action) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = action(database.transaction("handles", mode).objectStore("handles"));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function rememberFolder(handle) {
  return storeRequest("readwrite", (store) => store.put(handle, "folder"));
}

export function rememberedFolder() {
  return storeRequest("readonly", (store) => store.get("folder")).catch(() => undefined);
}

export async function hasPermission(handle) {
  return (await handle.queryPermission({ mode: "readwrite" })) === "granted";
}

export async function requestPermission(handle) {
  return (await handle.requestPermission({ mode: "readwrite" })) === "granted";
}

async function collectFirmware(directory, path = [], depth = 0) {
  const found = [];
  for await (const entry of directory.values()) {
    if (entry.kind === "file" && entry.name.endsWith(".bin")) found.push({ path: [...path, entry.name].join("/"), file: await entry.getFile() });
    if (entry.kind === "directory" && !entry.name.startsWith(".") && depth < 3) found.push(...(await collectFirmware(entry, [...path, entry.name], depth + 1)));
  }
  return found;
}

export async function connectFolder(directory, onExternalChange) {
  const found = await findKeymapFile(directory);
  if (!found) throw new Error(`No keymap.c found in “${directory.name}” (searched 3 levels deep)`);
  let lastSeen = null;
  let stopped = false;
  let writing = Promise.resolve();

  async function read() {
    const file = await found.handle.getFile();
    lastSeen = { modified: file.lastModified, size: file.size, text: await file.text() };
    return lastSeen.text;
  }

  async function checkDisk() {
    const file = await found.handle.getFile();
    if (file.lastModified === lastSeen.modified && file.size === lastSeen.size) return null;
    const text = await file.text();
    const changed = text !== lastSeen.text;
    lastSeen = { modified: file.lastModified, size: file.size, text };
    return changed ? text : null;
  }

  async function poll() {
    if (stopped) return;
    const check = writing.catch(() => undefined).then(checkDisk);
    writing = check.catch(() => undefined);
    try {
      const text = await check;
      if (text !== null && !stopped) onExternalChange(text);
    } catch (error) {
      if (!stopped) onExternalChange(null, error);
    }
    setTimeout(poll, pollInterval);
  }

  async function write(text, expected) {
    writing = writing.catch(() => undefined).then(async () => {
      const onDisk = await (await found.handle.getFile()).text();
      if (onDisk !== expected) {
        const file = await found.handle.getFile();
        lastSeen = { modified: file.lastModified, size: file.size, text: onDisk };
        return { conflict: onDisk };
      }
      const writable = await found.handle.createWritable();
      await writable.write(text);
      await writable.close();
      const file = await found.handle.getFile();
      lastSeen = { modified: file.lastModified, size: file.size, text };
      return { written: true };
    });
    return writing;
  }

  async function siblingHandle(name, create = false) {
    try {
      return await found.directory.getFileHandle(name, { create });
    } catch (error) {
      if (error.name === "NotFoundError") return null;
      throw error;
    }
  }

  async function readSibling(name) {
    const handle = await siblingHandle(name);
    return handle ? (await handle.getFile()).text() : null;
  }

  async function writeSiblingNow(name, text, expected) {
    const onDisk = await readSibling(name);
    if ((onDisk ?? "") !== (expected ?? "")) return { conflict: onDisk ?? "" };
    const writable = await (await siblingHandle(name, true)).createWritable();
    await writable.write(text);
    await writable.close();
    return { written: true };
  }

  function writeSibling(name, text, expected) {
    writing = writing.catch(() => undefined).then(() => writeSiblingNow(name, text, expected));
    return writing;
  }

  async function siblingFiles() {
    const files = new Map();
    for await (const entry of found.directory.values()) {
      if (entry.kind === "file" && /\.(c|h|mk|json|md)$/.test(entry.name)) files.set(entry.name, await (await entry.getFile()).text());
    }
    return files;
  }

  const initialText = await read();
  setTimeout(poll, pollInterval);
  return {
    folderName: directory.name,
    path: found.path,
    initialText,
    write,
    readSibling,
    writeSibling,
    siblingFiles,
    firmwareFiles: () => collectFirmware(directory),
    keymapModified: async () => (await found.handle.getFile()).lastModified,
    stop: () => {
      stopped = true;
    },
  };
}
