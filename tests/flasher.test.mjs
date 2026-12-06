import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { flashFirmware, firmwareImage, bootloaders, revisionOfFirmware } from "../js/flasher.js";

function suffix(vendorId, productId) {
  const bytes = new Uint8Array(16);
  bytes.set([0xff, 0xff, productId & 0xff, productId >> 8, vendorId & 0xff, vendorId >> 8, 0x00, 0x01, 0x55, 0x46, 0x44, 16]);
  return bytes;
}

function firmware(length, bootloader) {
  const body = Uint8Array.from({ length }, (_, i) => (i * 7 + 3) & 0xff);
  const file = new Uint8Array(length + 16);
  file.set(body);
  file.set(suffix(bootloader.vendorId, bootloader.productId), length);
  return { body, file };
}

function mockBootloader(bootloader, options = {}) {
  const flash = new Map();
  const log = [];
  let pointer = 0;
  let busyPolls = 0;
  let state = options.startInError ? 0x0a : 0x02;
  let status = options.startInError ? 0x0e : 0;
  const statusBytes = () => new DataView(new Uint8Array([status, 1, 0, 0, state, 0]).buffer);
  return {
    vendorId: bootloader.vendorId,
    productId: bootloader.productId,
    configuration: null,
    flash,
    log,
    open: async () => log.push("open"),
    close: async () => log.push("close"),
    selectConfiguration: async () => log.push("config"),
    claimInterface: async () => log.push("claim"),
    selectAlternateInterface: async () => log.push("alt"),
    controlTransferIn: async (setup) => {
      assert.equal(setup.request, 0x03);
      if (busyPolls > 0) {
        busyPolls -= 1;
        state = busyPolls > 0 ? 0x04 : 0x05;
      }
      return { status: "ok", data: statusBytes() };
    },
    controlTransferOut: async (setup, data) => {
      if (setup.request === 0x04) {
        state = 0x02;
        status = 0;
        log.push("clear");
        return { status: "ok" };
      }
      assert.equal(setup.request, 0x01);
      if (setup.value === 0) {
        const address = data[1] | (data[2] << 8) | (data[3] << 16) | (data[4] << 24 >>> 0);
        const absolute = address >>> 0;
        if (data[0] === 0x41) {
          for (let i = 0; i < 2048; i++) flash.set(absolute + i, 0xff);
          log.push(`erase ${absolute.toString(16)}`);
        }
        if (data[0] === 0x21) pointer = absolute;
      } else if (data.length === 0) {
        log.push(`leave ${pointer.toString(16)}`);
      } else {
        data.forEach((byte, i) => flash.set(pointer + i, byte));
        log.push(`write ${pointer.toString(16)} ${data.length}`);
      }
      busyPolls = 2;
      state = 0x04;
      return { status: "ok" };
    },
  };
}

for (const bootloader of bootloaders) {
  test(`flashes ${bootloader.revision} at the right address`, async () => {
    const { body, file } = firmware(5000, bootloader);
    const device = mockBootloader(bootloader);
    const phases = [];
    await flashFirmware(device, file, (progress) => phases.push(progress.phase));
    body.forEach((byte, i) => assert.equal(device.flash.get(bootloader.start + i), byte));
    assert.equal(device.flash.has(bootloader.start + body.length), true, "page after image erased");
    assert.equal(device.flash.get(bootloader.start + body.length + 16), 0xff, "suffix not written");
    assert.deepEqual(device.log.filter((entry) => entry.startsWith("write")).map((entry) => entry.split(" ")[2]), ["2048", "2048", "904"]);
    assert.equal(device.log.at(-2), `leave ${bootloader.start.toString(16)}`);
    assert.ok(phases.includes("erasing") && phases.includes("writing") && phases.at(-1) === "done");
  });
}

test("clears an error state before flashing", async () => {
  const { file } = firmware(100, bootloaders[1]);
  const device = mockBootloader(bootloaders[1], { startInError: true });
  await flashFirmware(device, file);
  assert.ok(device.log.includes("clear"));
});

test("refuses firmware for the other revision", () => {
  const { file } = firmware(100, bootloaders[0]);
  assert.throws(() => firmwareImage(file, bootloaders[1]), /Moonlander reva/);
});

test("refuses files without suffix", () => {
  assert.throws(() => firmwareImage(new Uint8Array(100), bootloaders[0]), /no DFU suffix/);
});

test("detects revision of real Oryx binaries", { skip: !existsSync("/home/core/moonlander/zsa_moonlander_reva_myRYq.bin") }, () => {
  assert.equal(revisionOfFirmware(new Uint8Array(readFileSync("/home/core/moonlander/zsa_moonlander_reva_myRYq.bin"))), "reva");
  assert.equal(revisionOfFirmware(new Uint8Array(readFileSync("/home/core/moonlander/zsa_moonlander_revb_myRYq.bin"))), "revb");
});
