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

  async function poll() {
    if (stopped) return;
    try {
      await writing;
      const file = await found.handle.getFile();
      if (file.lastModified !== lastSeen.modified || file.size !== lastSeen.size) {
        const text = await file.text();
        const changed = text !== lastSeen.text;
        lastSeen = { modified: file.lastModified, size: file.size, text };
        if (changed) onExternalChange(text);
      }
    } catch (error) {
      onExternalChange(null, error);
    }
    setTimeout(poll, pollInterval);
  }

  async function write(text) {
    writing = writing.catch(() => undefined).then(async () => {
      const writable = await found.handle.createWritable();
      await writable.write(text);
      await writable.close();
      const file = await found.handle.getFile();
      lastSeen = { modified: file.lastModified, size: file.size, text };
    });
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
    siblingFiles,
    stop: () => {
      stopped = true;
    },
  };
}
