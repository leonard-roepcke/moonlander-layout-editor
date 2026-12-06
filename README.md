# Moonlander Layout Editor

View and edit a Moonlander QMK keymap (`keymap.c`, e.g. from an exported source zip) in the browser.

**App:** https://leonard-roepcke.github.io/moonlander-layout-editor/

- Files, downloads, theme, **New layout** (a fresh German QWERTZ layout; undo brings the old one back) and **How to use** live in the ☰ menu at the top right.
- **Open folder (live)** (Chromium-based browsers): pick the folder that contains `keymap.c`. Every edit is written to the file at once, and changes made to the file by anything else (an editor, a script, an AI agent) show up in the app within a second.
- **Open file…**: open a source `.zip` or a `keymap.c`, edit it, then download `keymap.c` or a source zip.
- Click a key to edit it, drag a key onto another to swap them, `Ctrl+Z` / `Ctrl+Shift+Z` to undo and redo, `0`–`7` to switch layers.
- Shift/Ctrl-click or drag a box on empty board space to select several keys (`Ctrl+A` selects all): `Delete` clears them, the side panel assigns one key to all, and dragging one moves the whole group (displaced keys fill the gap).
- `+` after the layer cards adds a layer: transparent, blocked, QWERTZ (adds `#include "keymap_german.h"` when needed) or a copy of the current layer. Click the active layer card again (or its `…` button) to delete any layer: references to it are listed first, higher layers and their LED colours move down by one, and undo brings it back.
- **Colors** (toggle above the board, or `C`) paints the key LEDs of each layer: a picker with eyedropper, swatches from your layout, and smart fills (by key type with layer keys in their target layer's colour, keys leading to a layer, gradient, copy from another layer, layer card colour, clear). Colours are stored as Oryx-style `ledmap` HSV values in `keymap.c` (LED order from `g_led_config`); a layout without colours gets the `ledmap`, `set_layer_color` and `rgb_matrix_indicators_user` code on the first paint.
- **Lighting…** (☰ menu) sets the default effect, extra effects on the effect key, speed, brightness, timeout and layer colours, with a live preview. It writes `config.h` (only the matching `#undef ENABLE_RGB_MATRIX_*` lines are removed, existing values are edited in place, the rest goes into a `layout-editor: lighting` block) and, for the ripple on key press and power-up defaults, a generated block between `/* layout-editor: lighting begin/end */` markers in `keymap.c`. Turning them off removes the block byte for byte.
- Keyboard first: arrow keys move between keys, `Enter` edits, `Delete` makes a key transparent, `Ctrl+K` searches keys, layers and actions, `?` lists all shortcuts.
- "Press a key" in the key editor assigns whatever you press on your own keyboard (shortcuts such as `Ctrl+C` included).
- Light and dark theme (follows the system setting until you pick one); on a phone the two halves are stacked for reading.

Only the `keymaps[]` array is rewritten; everything else in `keymap.c` (macros, LED maps, …) stays exactly as it was. An unchanged file round-trips byte for byte.

## Command line

`tools/keymap.mjs` edits the same file from a terminal (handy for scripts and AI agents, the app picks the change up live):

```sh
node tools/keymap.mjs path/to/keymap.c show 0           # grid of layer 0 with key numbers
node tools/keymap.mjs path/to/keymap.c list 0           # "layer index keycode" lines
node tools/keymap.mjs path/to/keymap.c set 0 15 KC_Q    # set layer 0, key 15
node tools/keymap.mjs path/to/keymap.c swap 0 15 16     # swap two keys
```

## Building firmware

`tools/build-firmware.sh` compiles the folder into flashable `.bin` files, locally and without root:

```sh
tools/build-firmware.sh path/to/layout_source            # both board revisions -> path/to/layout_source/firmware/
tools/build-firmware.sh path/to/layout_source revb       # only rev B
```

On first run it downloads the ARM GCC toolchain (to `~/.local/share/arm-gnu-toolchain`), installs the `qmk` command with `uv` if missing, and clones ZSA's QMK fork (`firmware25`, to `~/.cache/moonlander-layout-editor`). `tools/bin/dfu-suffix` is a small stand-in for `dfu-util`'s tool, so the `.bin` gets the same DFU trailer as Oryx builds. ## Flashing (one click)

Click **Flash**. The Flash Assistant compiles the current layout, waits for the keyboard to enter reset mode (press your `QK_BOOT` key or the reset button), detects rev A (STM32 bootloader, `0483:df11`) or rev B (ZSA bootloader, `3297:2003`) and writes the firmware over WebUSB (Chromium-based browsers). The first time, the browser asks you to pick the keyboard once; after that it is detected automatically, and the board revision is remembered so compiling starts right away.

The app compiles in the background after every change (the Flash button shows a spinner, then a check), so pressing Flash usually only writes the firmware. After the first full build (~30 s) the helper recompiles just the keymap and relinks, which takes about 1 s and gives byte-identical output; changes to `config.h`, `rules.mk` or `keymap.json` trigger a full build again.

Compiling happens in a small local **build helper** (`tools/build-server.mjs`, `127.0.0.1:7654`) because browsers cannot run the ARM compiler. Install it once; it then starts at login:

```sh
tools/install-helper.sh
```

The helper only answers this site and `localhost`, only accepts `keymap.c`, `config.h`, `keymap.json` (`zsa/*` modules) and plain `NAME = value` lines in `rules.mk`, and compiles with `tools/build-firmware.sh`. Chrome may ask once to let the site reach apps on this device: allow it.

The DFU sequence follows the one in ZSA's open-source flasher Zapp; the code here is an independent implementation.

## Development

```sh
npm install        # test driver only, the app has no dependencies
npm test           # unit tests
npm run e2e        # browser tests (uses /usr/bin/chromium, override with CHROMIUM_PATH)
npm run serve      # http://localhost:8765
```

Not affiliated with ZSA.
