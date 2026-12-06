const namedCodes = {
  Enter: "KC_ENTER", NumpadEnter: "KC_KP_ENTER", Escape: "KC_ESCAPE", Backspace: "KC_BSPC", Tab: "KC_TAB", Space: "KC_SPACE",
  Minus: "KC_MINUS", Equal: "KC_EQUAL", BracketLeft: "KC_LBRC", BracketRight: "KC_RBRC", Backslash: "KC_BSLS",
  Semicolon: "KC_SCLN", Quote: "KC_QUOTE", Backquote: "KC_GRAVE", Comma: "KC_COMMA", Period: "KC_DOT", Slash: "KC_SLASH",
  IntlBackslash: "KC_NUBS", CapsLock: "KC_CAPS_LOCK", Delete: "KC_DELETE", Insert: "KC_INSERT", Home: "KC_HOME", End: "KC_END",
  PageUp: "KC_PAGE_UP", PageDown: "KC_PAGE_DOWN", ArrowLeft: "KC_LEFT", ArrowRight: "KC_RIGHT", ArrowUp: "KC_UP", ArrowDown: "KC_DOWN",
  PrintScreen: "KC_PRINT_SCREEN", ScrollLock: "KC_SCROLL_LOCK", Pause: "KC_PAUSE", ContextMenu: "KC_APPLICATION",
  ShiftLeft: "KC_LEFT_SHIFT", ShiftRight: "KC_RIGHT_SHIFT", ControlLeft: "KC_LEFT_CTRL", ControlRight: "KC_RIGHT_CTRL",
  AltLeft: "KC_LEFT_ALT", AltRight: "KC_RIGHT_ALT", MetaLeft: "KC_LEFT_GUI", MetaRight: "KC_RIGHT_GUI", OSLeft: "KC_LEFT_GUI", OSRight: "KC_RIGHT_GUI",
  NumLock: "KC_NUM_LOCK", NumpadDecimal: "KC_KP_DOT", NumpadDivide: "KC_KP_SLASH", NumpadMultiply: "KC_KP_ASTERISK",
  NumpadSubtract: "KC_KP_MINUS", NumpadAdd: "KC_KP_PLUS", AudioVolumeMute: "KC_AUDIO_MUTE", AudioVolumeUp: "KC_AUDIO_VOL_UP",
  AudioVolumeDown: "KC_AUDIO_VOL_DOWN", MediaPlayPause: "KC_MEDIA_PLAY_PAUSE", MediaTrackNext: "KC_MEDIA_NEXT_TRACK",
  MediaTrackPrevious: "KC_MEDIA_PREV_TRACK", MediaStop: "KC_MEDIA_STOP",
};

export function keycodeFromEvent(event) {
  if (namedCodes[event.code]) return namedCodes[event.code];
  const letter = event.code.match(/^Key([A-Z])$/);
  if (letter) return `KC_${letter[1]}`;
  const digit = event.code.match(/^(?:Digit)([0-9])$/);
  if (digit) return `KC_${digit[1]}`;
  const numpad = event.code.match(/^Numpad([0-9])$/);
  if (numpad) return `KC_KP_${numpad[1]}`;
  const functionKey = event.code.match(/^F([0-9]{1,2})$/);
  if (functionKey && Number(functionKey[1]) <= 24) return `KC_F${functionKey[1]}`;
  return null;
}
