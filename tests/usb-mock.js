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
      removeEventListener: (type, listener) => listeners.removeEventListener(type, listener),
    },
  });
  window.mockUsbFlash = flash;
  window.mockBuilds = [];
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, options = {}) => {
    const url = String(input);
    if (!url.startsWith("http://127.0.0.1:7654") || window.mockUseRealHelper) return realFetch(input, options);
    if (window.mockHelperDown) throw new TypeError("Failed to fetch");
    if (url.endsWith("/health")) return new Response(JSON.stringify({ ok: true }), { status: 200 });
    const request = JSON.parse(options.body);
    window.mockBuilds.push(request);
    if (request.files["keymap.c"].includes("BROKEN")) return new Response(JSON.stringify({ error: "The layout did not compile.", log: "keymap.c:12: error: BROKEN undeclared" }), { status: 422 });
    const body = Uint8Array.from({ length: 5000 }, (_, i) => (i * 13) & 0xff);
    const suffix = request.revision === "revb" ? [0xff, 0xff, 0x03, 0x20, 0x97, 0x32, 0x00, 0x01, 0x55, 0x46, 0x44, 16, 0, 0, 0, 0] : [0xff, 0xff, 0x11, 0xdf, 0x83, 0x04, 0x00, 0x01, 0x55, 0x46, 0x44, 16, 0, 0, 0, 0];
    await new Promise((resolve) => setTimeout(resolve, 300));
    return new Response(new Blob([body, new Uint8Array(suffix)]), { status: 200 });
  };
})();
