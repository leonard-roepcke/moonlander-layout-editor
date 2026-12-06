import { describeKeycode, parseKeycode } from "./keycode.js";

const descriptions = new Map();
const parsed = new Map();

export function describeCached(code) {
  if (!descriptions.has(code)) descriptions.set(code, describeKeycode(code));
  return descriptions.get(code);
}

export function parseCached(code) {
  if (!parsed.has(code)) parsed.set(code, parseKeycode(code));
  return parsed.get(code);
}
