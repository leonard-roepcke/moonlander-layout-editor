import { boardSize, keyPositions } from "./geometry.js";
import { describeKeycode } from "./keycode.js";

export const layerColors = ["#7aa2f7", "#9ece6a", "#ff966c", "#c099ff", "#4fd6be", "#ffc777", "#f7768e", "#86e1fc"];

function inheritedLabel(keymap, layer, index) {
  for (let below = layer - 1; below >= 0; below--) {
    const description = describeKeycode(keymap.layers[below][index]);
    if (description.kind !== "transparent") return description.tap;
  }
  return "";
}

function keyContent(keymap, layer, index) {
  const description = describeKeycode(keymap.layers[layer][index]);
  const parts = [`<span class="tap"></span>`];
  if (description.hold) parts.push(`<span class="hold"></span>`);
  if (description.kind === "transparent" && layer > 0) parts.push(`<span class="inherited"></span>`);
  return { description, html: parts.join("") };
}

function fillKey(element, keymap, layer, index) {
  const { description, html } = keyContent(keymap, layer, index);
  element.className = `key ${description.kind}${keyPositions[index].thumb ? " thumb" : ""}`;
  element.innerHTML = html;
  element.querySelector(".tap").textContent = description.tap;
  element.querySelector(".hold")?.replaceChildren(description.hold);
  element.querySelector(".inherited")?.replaceChildren(inheritedLabel(keymap, layer, index));
  if (description.layer !== undefined) element.style.setProperty("--target-color", layerColors[description.layer % layerColors.length]);
  element.title = `${keymap.layers[layer][index]}  (key #${index})`;
}

function placeKey(element, position) {
  element.style.left = `calc(var(--u) * ${position.x} + 2px)`;
  element.style.top = `calc(var(--u) * ${position.y} + 2px)`;
  element.style.width = `calc(var(--u) * ${position.width} - 4px)`;
  element.style.height = `calc(var(--u) * ${position.height} - 4px)`;
  element.style.transform = position.angle ? `rotate(${position.angle}deg)` : "";
}

function attachDrag(element, index, handlers) {
  element.draggable = true;
  element.addEventListener("dragstart", (event) => event.dataTransfer.setData("text/plain", String(index)));
  element.addEventListener("dragover", (event) => {
    event.preventDefault();
    element.classList.add("drop-target");
  });
  element.addEventListener("dragleave", () => element.classList.remove("drop-target"));
  element.addEventListener("drop", (event) => {
    event.preventDefault();
    element.classList.remove("drop-target");
    const from = Number(event.dataTransfer.getData("text/plain"));
    if (Number.isInteger(from) && from !== index) handlers.onSwap(from, index);
  });
}

export function renderBoard(container, view, handlers) {
  container.style.width = `calc(var(--u) * ${boardSize.width})`;
  container.style.height = `calc(var(--u) * ${boardSize.height})`;
  container.replaceChildren(
    ...keyPositions.map((position, index) => {
      const element = document.createElement("div");
      element.dataset.index = String(index);
      fillKey(element, view.keymap, view.layer, index);
      placeKey(element, position);
      if (index === view.selected) element.classList.add("selected");
      if (view.flashKeys.has(index)) element.classList.add("flash");
      element.addEventListener("click", () => handlers.onSelect(index));
      attachDrag(element, index, handlers);
      return element;
    }),
  );
}

export function fitBoard(container) {
  const available = container.parentElement.clientWidth - 8;
  const unit = Math.max(36, Math.min(64, Math.floor(available / boardSize.width)));
  document.documentElement.style.setProperty("--u", `${unit}px`);
}
