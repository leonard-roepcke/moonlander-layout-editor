(() => {
  const flash = new Map();
  let pointer = 0;
  let busyPolls = 0;
  let state = 0x02;
  const device = {
    vendorId: 0x3297,
    productId: 0x2003,
    configuration: null,
    open: async () => undefined,
    close: async () => undefined,
    selectConfiguration: async () => undefined,
    claimInterface: async () => undefined,
    selectAlternateInterface: async () => undefined,
    controlTransferIn: async () => {
      if (busyPolls > 0) {
        busyPolls -= 1;
        state = busyPolls > 0 ? 0x04 : 0x05;
      }
      return { status: "ok", data: new DataView(new Uint8Array([0, 1, 0, 0, state, 0]).buffer) };
    },
    controlTransferOut: async (setup, data) => {
      if (setup.value === 0 && data[0] === 0x21) pointer = (data[1] | (data[2] << 8) | (data[3] << 16) | (data[4] << 24)) >>> 0;
      if (setup.value === 2) data.forEach((byte, index) => flash.set(pointer + index, byte));
      if (setup.value === 2 && data.length === 0) window.mockUsbLeft = true;
      busyPolls = 2;
      state = 0x04;
      return { status: "ok" };
    },
  };
  const listeners = new EventTarget();
  Object.defineProperty(navigator, "usb", {
    value: {
      getDevices: async () => [device],
      requestDevice: async () => device,
      addEventListener: (type, listener) => listeners.addEventListener(type, listener),
    },
  });
  window.mockUsbFlash = flash;
})();
