const blockSize = 2048;
const suffixLength = 16;
const flashEnd = 0x08040000;
const settleDelay = typeof process !== "undefined" && process.env?.NODE_TEST_CONTEXT ? 0 : 1000;

const request = { download: 0x01, getStatus: 0x03, clearStatus: 0x04 };
const dfuState = { downloadBusy: 0x04, downloadIdle: 0x05, error: 0x0a };
const dfuseCommand = { setAddress: 0x21, erasePage: 0x41 };

export const bootloaders = [
  { vendorId: 0x0483, productId: 0xdf11, revision: "reva", name: "Moonlander rev A (STM32 bootloader)", start: 0x08000000 },
  { vendorId: 0x3297, productId: 0x2003, revision: "revb", name: "Moonlander rev B (ZSA bootloader)", start: 0x08002000 },
];

export const usbFlashingSupported = typeof navigator !== "undefined" && "usb" in navigator;

export function bootloaderFor(device) {
  return bootloaders.find((entry) => entry.vendorId === device.vendorId && entry.productId === device.productId) ?? null;
}

export function readSuffix(bytes) {
  if (bytes.length < suffixLength) return null;
  const suffix = bytes.subarray(bytes.length - suffixLength);
  const magic = String.fromCharCode(suffix[8], suffix[9], suffix[10]);
  if (magic !== "UFD" || suffix[11] !== suffixLength) return null;
  return { productId: suffix[2] | (suffix[3] << 8), vendorId: suffix[4] | (suffix[5] << 8) };
}

export function revisionOfFirmware(bytes) {
  const suffix = readSuffix(bytes);
  if (!suffix) return null;
  return bootloaders.find((entry) => entry.vendorId === suffix.vendorId && entry.productId === suffix.productId)?.revision ?? "unknown";
}

export function firmwareImage(bytes, bootloader) {
  const suffix = readSuffix(bytes);
  if (!suffix) throw new Error("This file has no DFU suffix, so its board revision is unknown. Use a .bin built for the Moonlander.");
  if (suffix.vendorId !== bootloader.vendorId || suffix.productId !== bootloader.productId) {
    const revision = revisionOfFirmware(bytes);
    throw new Error(`This firmware is for ${revision === "unknown" ? "another device" : `Moonlander ${revision}`}, but the connected keyboard is ${bootloader.name}.`);
  }
  const image = bytes.subarray(0, bytes.length - suffixLength);
  if (bootloader.start + image.length + blockSize > flashEnd) throw new Error(`Firmware is too large (${image.length} bytes).`);
  return image;
}

function addressCommand(command, address) {
  return new Uint8Array([command, address & 0xff, (address >>> 8) & 0xff, (address >>> 16) & 0xff, (address >>> 24) & 0xff]);
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function setup(requestCode, value) {
  return { requestType: "class", recipient: "interface", request: requestCode, value, index: 0 };
}

async function controlOut(device, requestCode, value, data) {
  const result = await device.controlTransferOut(setup(requestCode, value), data);
  if (result.status !== "ok") throw new Error(`USB request ${requestCode} failed (${result.status})`);
}

async function getStatus(device) {
  const result = await device.controlTransferIn(setup(request.getStatus, 0), 6);
  if (result.status !== "ok" || !result.data || result.data.byteLength < 6) throw new Error("The bootloader did not report its status");
  const view = result.data;
  return { status: view.getUint8(0), pollTimeout: view.getUint8(1) | (view.getUint8(2) << 8) | (view.getUint8(3) << 16), state: view.getUint8(4) };
}

async function pollWhile(device, initial, keepPolling) {
  let current = initial;
  while (keepPolling(current)) {
    if (current.state === dfuState.error) throw new Error(`The bootloader reported error ${current.status}`);
    await wait(Math.max(current.pollTimeout, 20));
    current = await getStatus(device);
  }
  if (current.status !== 0) throw new Error(`The bootloader reported error ${current.status}`);
  return current;
}

async function dfuseCommandAt(device, command, address) {
  await controlOut(device, request.download, 0, addressCommand(command, address));
  return pollWhile(device, await getStatus(device), (current) => current.state === dfuState.downloadBusy);
}

async function downloadBlock(device, data) {
  await controlOut(device, request.download, 2, data);
  return pollWhile(device, await getStatus(device), (current) => current.state !== dfuState.downloadIdle);
}

async function openBootloader(device) {
  await device.open();
  if (device.configuration === null) await device.selectConfiguration(1);
  await device.claimInterface(0);
  await device.selectAlternateInterface(0, 0);
  const status = await getStatus(device);
  if (status.state !== dfuState.error && status.status === 0) return;
  await controlOut(device, request.clearStatus, 0, new Uint8Array());
  const cleared = await getStatus(device);
  if (cleared.status !== 0) throw new Error("Could not clear the bootloader's error state. Unplug the keyboard and try again.");
}

async function erase(device, start, end, report) {
  for (let address = start; address < end; address += blockSize) {
    await dfuseCommandAt(device, dfuseCommand.erasePage, address);
    report("erasing", address - start + blockSize, end - start);
  }
}

async function write(device, image, start, report) {
  for (let offset = 0; offset < image.length; offset += blockSize) {
    await dfuseCommandAt(device, dfuseCommand.setAddress, start + offset);
    await downloadBlock(device, image.subarray(offset, offset + blockSize));
    report("writing", Math.min(offset + blockSize, image.length), image.length);
  }
}

async function leave(device, start) {
  await wait(settleDelay);
  await dfuseCommandAt(device, dfuseCommand.setAddress, start);
  await controlOut(device, request.download, 2, new Uint8Array());
  await getStatus(device).catch(() => undefined);
  await device.close().catch(() => undefined);
}

export async function flashFirmware(device, firmwareBytes, onProgress = () => undefined) {
  const bootloader = bootloaderFor(device);
  if (!bootloader) throw new Error("This USB device is not a Moonlander in reset mode.");
  const image = firmwareImage(firmwareBytes, bootloader);
  const end = bootloader.start + image.length + blockSize;
  const report = (phase, done, total) => onProgress({ phase, done, total });
  await openBootloader(device);
  await erase(device, bootloader.start, end, report);
  await write(device, image, bootloader.start, report);
  report("restarting", 1, 1);
  await leave(device, bootloader.start);
  report("done", 1, 1);
}

export async function knownBootloaders() {
  if (!usbFlashingSupported) return [];
  return (await navigator.usb.getDevices()).filter((device) => bootloaderFor(device));
}

export function requestBootloader() {
  return navigator.usb.requestDevice({ filters: bootloaders.map(({ vendorId, productId }) => ({ vendorId, productId })) });
}
