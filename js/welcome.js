import { describeCached as describeKeycode } from "./describe.js";
import { parseKeymap } from "./keymap.js";
import { layerColor } from "./board.js";
import { heroMarkup } from "./board-svg.js";

const maxLabelLength = 5;

function escapeText(text) {
  return text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
}

function heroCell(code) {
  const description = describeKeycode(code);
  const label = description.layer !== undefined ? `L${description.layer}` : description.tap;
  const shown = label.length <= maxLabelLength && description.kind !== "transparent" ? escapeText(label) : "";
  if (description.layer !== undefined) return { kind: "target", color: layerColor(description.layer), label: shown };
  if (description.kind === "modtap") return { kind: "accent", color: layerColor(2), label: shown };
  return { kind: description.kind, label: shown };
}

export async function renderHero(container) {
  try {
    const keymap = parseKeymap(await (await fetch("demo/keymap.c")).text());
    container.innerHTML = heroMarkup(keymap.layers[0].map(heroCell));
  } catch {
    container.hidden = true;
  }
}
