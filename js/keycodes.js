const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((letter) => [`KC_${letter}`, letter]);
const digits = "1234567890".split("").map((digit) => [`KC_${digit}`, digit]);
const functionKeys = Array.from({ length: 24 }, (_, i) => [`KC_F${i + 1}`, `F${i + 1}`]);

const groups = [
  { name: "Special", keys: [["KC_TRANSPARENT", "▽"], ["KC_NO", "✕"]] },
  { name: "Letters", keys: letters },
  { name: "Digits", keys: digits },
  {
    name: "Punctuation",
    keys: [
      ["KC_MINUS", "-"], ["KC_EQUAL", "="], ["KC_LBRC", "["], ["KC_RBRC", "]"], ["KC_BSLS", "\\"],
      ["KC_SCLN", ";"], ["KC_QUOTE", "'"], ["KC_GRAVE", "`"], ["KC_COMMA", ","], ["KC_DOT", "."],
      ["KC_SLASH", "/"], ["KC_NUHS", "#~"], ["KC_NUBS", "\\|"],
    ],
  },
  {
    name: "Shifted",
    keys: [
      ["KC_EXLM", "!"], ["KC_AT", "@"], ["KC_HASH", "#"], ["KC_DLR", "$"], ["KC_PERC", "%"],
      ["KC_CIRC", "^"], ["KC_AMPR", "&"], ["KC_ASTR", "*"], ["KC_LPRN", "("], ["KC_RPRN", ")"],
      ["KC_UNDS", "_"], ["KC_PLUS", "+"], ["KC_LCBR", "{"], ["KC_RCBR", "}"], ["KC_PIPE", "|"],
      ["KC_COLN", ":"], ["KC_DQUO", "\""], ["KC_TILD", "~"], ["KC_LABK", "<"], ["KC_RABK", ">"],
      ["KC_QUES", "?"],
    ],
  },
  {
    name: "Editing",
    keys: [
      ["KC_ENTER", "Enter"], ["KC_ESCAPE", "Esc"], ["KC_BSPC", "⌫"], ["KC_TAB", "Tab"], ["KC_SPACE", "Space"],
      ["KC_DELETE", "Del"], ["KC_INSERT", "Ins"], ["KC_HOME", "Home"], ["KC_END", "End"],
      ["KC_PAGE_UP", "PgUp"], ["KC_PAGE_DOWN", "PgDn"], ["KC_CAPS_LOCK", "Caps"], ["KC_PRINT_SCREEN", "PrtSc"],
      ["KC_SCROLL_LOCK", "ScrLk"], ["KC_PAUSE", "Pause"], ["KC_APPLICATION", "Menu"], ["QK_REPEAT_KEY", "Repeat"],
      ["CW_TOGG", "CapsWord"],
    ],
  },
  { name: "Arrows", keys: [["KC_LEFT", "←"], ["KC_DOWN", "↓"], ["KC_UP", "↑"], ["KC_RIGHT", "→"]] },
  {
    name: "Modifiers",
    keys: [
      ["KC_LEFT_SHIFT", "LShift"], ["KC_LEFT_CTRL", "LCtrl"], ["KC_LEFT_ALT", "LAlt"], ["KC_LEFT_GUI", "LGui"],
      ["KC_RIGHT_SHIFT", "RShift"], ["KC_RIGHT_CTRL", "RCtrl"], ["KC_RIGHT_ALT", "RAlt"], ["KC_RIGHT_GUI", "RGui"],
    ],
  },
  { name: "Function", keys: functionKeys },
  {
    name: "Mouse",
    keys: [
      ["KC_MS_UP", "Ms ↑"], ["KC_MS_DOWN", "Ms ↓"], ["KC_MS_LEFT", "Ms ←"], ["KC_MS_RIGHT", "Ms →"],
      ["KC_MS_BTN1", "Click L"], ["KC_MS_BTN2", "Click R"], ["KC_MS_BTN3", "Click M"],
      ["KC_MS_WH_UP", "Wheel ↑"], ["KC_MS_WH_DOWN", "Wheel ↓"], ["KC_MS_WH_LEFT", "Wheel ←"], ["KC_MS_WH_RIGHT", "Wheel →"],
      ["KC_MS_ACCEL0", "Accel 0"], ["KC_MS_ACCEL1", "Accel 1"], ["KC_MS_ACCEL2", "Accel 2"],
    ],
  },
  {
    name: "Media",
    keys: [
      ["KC_AUDIO_MUTE", "Mute"], ["KC_AUDIO_VOL_UP", "Vol +"], ["KC_AUDIO_VOL_DOWN", "Vol -"],
      ["KC_MEDIA_PLAY_PAUSE", "Play"], ["KC_MEDIA_NEXT_TRACK", "Next"], ["KC_MEDIA_PREV_TRACK", "Prev"],
      ["KC_MEDIA_STOP", "Stop"], ["KC_BRIGHTNESS_UP", "Bright +"], ["KC_BRIGHTNESS_DOWN", "Bright -"],
    ],
  },
  {
    name: "Numpad",
    keys: [
      ["KC_KP_0", "P0"], ["KC_KP_1", "P1"], ["KC_KP_2", "P2"], ["KC_KP_3", "P3"], ["KC_KP_4", "P4"],
      ["KC_KP_5", "P5"], ["KC_KP_6", "P6"], ["KC_KP_7", "P7"], ["KC_KP_8", "P8"], ["KC_KP_9", "P9"],
      ["KC_KP_DOT", "P."], ["KC_KP_SLASH", "P/"], ["KC_KP_ASTERISK", "P*"], ["KC_KP_MINUS", "P-"],
      ["KC_KP_PLUS", "P+"], ["KC_KP_ENTER", "PEnter"], ["KC_NUM_LOCK", "NumLk"],
    ],
  },
  {
    name: "German (QWERTZ)",
    keys: [
      ["DE_Z", "Z"], ["DE_Y", "Y"], ["DE_UDIA", "Ü"], ["DE_ODIA", "Ö"], ["DE_ADIA", "Ä"], ["DE_SS", "ß"],
      ["DE_CIRC", "^"], ["DE_ACUT", "´"], ["DE_GRV", "`"], ["DE_PLUS", "+"], ["DE_HASH", "#"], ["DE_MINS", "-"],
      ["DE_COMM", ","], ["DE_DOT", "."], ["DE_LABK", "<"], ["DE_RABK", ">"], ["DE_EURO", "€"], ["DE_AT", "@"],
      ["DE_SECT", "§"], ["DE_DEG", "°"], ["DE_QUES", "?"], ["DE_EXLM", "!"], ["DE_DQUO", "\""], ["DE_AMPR", "&"],
      ["DE_SLSH", "/"], ["DE_LPRN", "("], ["DE_RPRN", ")"], ["DE_EQL", "="], ["DE_ASTR", "*"], ["DE_LBRC", "["],
      ["DE_RBRC", "]"], ["DE_LCBR", "{"], ["DE_RCBR", "}"], ["DE_BSLS", "\\"], ["DE_PIPE", "|"], ["DE_TILD", "~"],
    ],
  },
  {
    name: "Keyboard",
    keys: [
      ["QK_BOOT", "Reset"], ["RGB_TOG", "RGB ⏻"], ["RGB_MODE_FORWARD", "RGB mode"], ["RGB_SLD", "RGB solid"],
      ["RGB_VAI", "RGB +"], ["RGB_VAD", "RGB -"], ["RGB_HUI", "Hue +"], ["RGB_HUD", "Hue -"],
      ["TOGGLE_LAYER_COLOR", "Layer LED"], ["LED_LEVEL", "LED level"],
    ],
  },
];

const aliases = {
  KC_TRNS: "KC_TRANSPARENT", _______: "KC_TRANSPARENT", XXXXXXX: "KC_NO",
  KC_ENT: "KC_ENTER", KC_ESC: "KC_ESCAPE", KC_BACKSPACE: "KC_BSPC", KC_SPC: "KC_SPACE",
  KC_MINS: "KC_MINUS", KC_EQL: "KC_EQUAL", KC_LEFT_BRACKET: "KC_LBRC", KC_RIGHT_BRACKET: "KC_RBRC",
  KC_BACKSLASH: "KC_BSLS", KC_SEMICOLON: "KC_SCLN", KC_QUOT: "KC_QUOTE", KC_GRV: "KC_GRAVE",
  KC_COMM: "KC_COMMA", KC_SLSH: "KC_SLASH", KC_DEL: "KC_DELETE", KC_INS: "KC_INSERT",
  KC_PGUP: "KC_PAGE_UP", KC_PGDN: "KC_PAGE_DOWN", KC_CAPS: "KC_CAPS_LOCK", KC_PSCR: "KC_PRINT_SCREEN",
  KC_LSFT: "KC_LEFT_SHIFT", KC_LCTL: "KC_LEFT_CTRL", KC_LALT: "KC_LEFT_ALT", KC_LGUI: "KC_LEFT_GUI",
  KC_RSFT: "KC_RIGHT_SHIFT", KC_RCTL: "KC_RIGHT_CTRL", KC_RALT: "KC_RIGHT_ALT", KC_RGUI: "KC_RIGHT_GUI",
  KC_RGHT: "KC_RIGHT", KC_MUTE: "KC_AUDIO_MUTE", KC_VOLU: "KC_AUDIO_VOL_UP", KC_VOLD: "KC_AUDIO_VOL_DOWN",
  KC_MPLY: "KC_MEDIA_PLAY_PAUSE", KC_MNXT: "KC_MEDIA_NEXT_TRACK", KC_MPRV: "KC_MEDIA_PREV_TRACK",
  KC_BTN1: "KC_MS_BTN1", KC_BTN2: "KC_MS_BTN2", KC_BTN3: "KC_MS_BTN3", QK_REP: "QK_REPEAT_KEY",
  RESET: "QK_BOOT", QK_BOOTLOADER: "QK_BOOT",
};

const labelByCode = new Map(groups.flatMap((group) => group.keys));

export const keyGroups = groups;

export const modifierNames = ["LCTL", "LSFT", "LALT", "LGUI", "RCTL", "RSFT", "RALT", "RGUI"];

export const modifierSymbols = {
  LCTL: "⌃", LSFT: "⇧", LALT: "⌥", LGUI: "◆", RCTL: "⌃ʳ", RSFT: "⇧ʳ", RALT: "⌥ʳ", RGUI: "◆ʳ",
};

export function canonicalCode(code) {
  return aliases[code] ?? code;
}

export function basicLabel(code) {
  const canonical = canonicalCode(code);
  if (labelByCode.has(canonical)) return labelByCode.get(canonical);
  const macro = canonical.match(/^ST_MACRO_(\d+)$/);
  if (macro) return `Macro ${macro[1]}`;
  return canonical.replace(/^(KC|QK)_/, "");
}

const extraSearchWords = {
  KC_BSPC: "backspace", KC_ENTER: "return", KC_ESCAPE: "escape", KC_LEFT_GUI: "super windows command meta",
  KC_RIGHT_GUI: "super windows command meta", KC_TRANSPARENT: "transparent trans", KC_NO: "none no-op",
  KC_SPACE: "spacebar", QK_BOOT: "bootloader flash", KC_AUDIO_VOL_UP: "volume", KC_AUDIO_VOL_DOWN: "volume",
  KC_AUDIO_MUTE: "volume", KC_MEDIA_PLAY_PAUSE: "music", KC_MINUS: "dash hyphen", KC_EQUAL: "equals",
  KC_GRAVE: "backtick", KC_SCLN: "semicolon", KC_QUOTE: "apostrophe", KC_SLASH: "question",
  DE_UDIA: "umlaut ue german", DE_ODIA: "umlaut oe german", DE_ADIA: "umlaut ae german", DE_SS: "eszett sharp s german", DE_EURO: "euro german",
};

const aliasesByCode = Object.entries(aliases).reduce((byCode, [alias, code]) => ({ ...byCode, [code]: [...(byCode[code] ?? []), alias] }), {});

export function searchText(code, label) {
  return [code, label, ...(aliasesByCode[code] ?? []), extraSearchWords[code] ?? ""].join(" ").toLowerCase();
}

export function isKnownBasic(code) {
  return labelByCode.has(canonicalCode(code));
}
