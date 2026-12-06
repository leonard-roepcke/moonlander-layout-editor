import { keyPlaceName, layouts, neighborKey } from "./geometry.js";
import { describeCached as describeKeycode } from "./describe.js";
import { caseMarkup } from "./board-svg.js";

const dragType = "application/x-moonlander-key";
const minSplitUnit = 42;
const maxUnit = 88;
const boardBottomSpace = 44;
const handlersByBoard = new WeakMap();

export const layerColors = ["#7c9cff", "#5fd4a0", "#ff9b6b", "#c58cff", "#46d3e6", "#f5c55f", "#ff7a9a", "#a3e36b"];

export function layerColor(layer) {
  return layerColors[layer % layerColors.length];
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

export function chooseLayout(availableWidth, availableHeight) {
  const splitUnit = Math.floor(availableWidth / layouts.split.size.width);
  if (splitUnit < minSplitUnit) return { layout: layouts.stacked, unit: clamp(Math.floor(availableWidth / layouts.stacked.size.width), 28, 62) };
  const heightUnit = Math.floor(availableHeight / layouts.split.size.height);
  return { layout: layouts.split, unit: clamp(Math.min(splitUnit, heightUnit), minSplitUnit, maxUnit) };
}

function inheritedLabel(keymap, layer, index) {
  if (layer === 0) return "";
  const description = describeKeycode(keymap.layers[0][index]);
  return description.kind === "transparent" || description.kind === "none" ? "" : description.tap;
}

function sizeClass(text) {
  if (text.length > 9) return " xlong";
  if (text.length > 4) return " long";
  return "";
}

function spokenKey(description, inherited) {
  if (description.kind === "transparent") return inherited ? `transparent, falls through to ${inherited}` : "transparent";
  if (description.kind === "none") return "disabled";
  return description.hold ? `tap ${description.tap}, hold ${description.hold}` : description.tap;
}

function tipText(code, description, inherited, index) {
  const lines = [description.kind === "transparent" ? "Transparent ▽" : `${description.tap}   ${code}`];
  if (description.hold) lines.push(`Hold: ${description.hold}`);
  if (description.kind === "transparent") lines.push(inherited ? `Falls through to “${inherited}”` : "Falls through to the layer below");
  lines.push(`${keyPlaceName(index)} · key #${index}`);
  return lines.join("\n");
}

function tapNode(description) {
  const tap = document.createElement("span");
  tap.className = "tap";
  if (description.kind !== "layer") {
    tap.textContent = description.kind === "transparent" ? "▽" : description.tap;
    return tap;
  }
  const [verb, ...target] = description.tap.split(" ");
  const verbNode = Object.assign(document.createElement("span"), { className: "verb", textContent: verb === "Go" ? "Go to" : verb });
  tap.append(verbNode, ` ${target.filter((word) => word !== "to").join(" ")}`);
  return tap;
}

function contentNodes(description, inherited) {
  const nodes = [tapNode(description)];
  if (description.hold) nodes.push(Object.assign(document.createElement("span"), { className: "hold", textContent: description.hold }));
  if (description.kind === "transparent" && inherited) nodes.push(Object.assign(document.createElement("span"), { className: "inherited", textContent: inherited }));
  return nodes;
}

function fillKey(element, keymap, layer, index) {
  const code = keymap.layers[layer][index];
  const inherited = inheritedLabel(keymap, layer, index);
  const signature = `${layer}|${code}|${inherited}`;
  if (element.dataset.signature === signature) return;
  const description = describeKeycode(code);
  element.dataset.signature = signature;
  element.dataset.kind = `${description.kind}${sizeClass(description.kind === "layer" ? "" : description.tap)}`;
  element.replaceChildren(...contentNodes(description, inherited));
  element.setAttribute("aria-label", `${keyPlaceName(index)}, key ${index}: ${spokenKey(description, inherited)}`);
  element.dataset.tip = tipText(code, description, inherited, index);
  if (description.layer === undefined) {
    delete element.dataset.target;
    return element.style.removeProperty("--target-color");
  }
  element.dataset.target = String(description.layer);
  element.style.setProperty("--target-color", layerColor(description.layer));
}

function placeKey(element, position) {
  element.style.left = `calc(var(--u) * ${position.x} + var(--gap))`;
  element.style.top = `calc(var(--u) * ${position.y} + var(--gap))`;
  element.style.width = `calc(var(--u) * ${position.width} - 2 * var(--gap))`;
  element.style.height = `calc(var(--u) * ${position.height} - 2 * var(--gap))`;
  element.style.setProperty("--angle", `${position.angle}deg`);
}

function keyElement(index) {
  const element = document.createElement("div");
  element.dataset.index = String(index);
  element.setAttribute("role", "button");
  element.draggable = true;
  return element;
}

function updateState(element, index, view, focusIndex) {
  const selected = index === view.selected;
  element.className = `key ${element.dataset.kind}${layouts.split.keys[index].thumb ? " thumb" : ""}${selected ? " selected" : ""}${element.classList.contains("flash") ? " flash" : ""}`;
  element.setAttribute("aria-pressed", String(selected));
  element.tabIndex = index === focusIndex ? 0 : -1;
}

function restartFlash(element) {
  element.classList.remove("flash");
  void element.offsetWidth;
  element.classList.add("flash");
}

function ensureCase(container, layout) {
  if (container.dataset.layout === layout.name) return;
  container.dataset.layout = layout.name;
  const svg = container.querySelector(".case") ?? container.insertAdjacentElement("afterbegin", document.createElementNS("http://www.w3.org/2000/svg", "svg"));
  svg.setAttribute("class", "case");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("viewBox", `0 0 ${layout.size.width} ${layout.size.height}`);
  svg.innerHTML = caseMarkup(layout, "case-gradient");
}

function ensureKeys(container) {
  const existing = container.querySelectorAll(".key");
  if (existing.length === layouts.split.keys.length) return [...existing];
  existing.forEach((key) => key.remove());
  const created = layouts.split.keys.map((key) => keyElement(key.index));
  container.append(...created);
  return created;
}

function boardKey(event) {
  return event.target.closest?.(".key[data-index]");
}

function onDrop(event, handlers) {
  const target = boardKey(event);
  if (!target) return;
  event.preventDefault();
  target.classList.remove("drop-target");
  const data = event.dataTransfer.getData(dragType);
  const index = Number(target.dataset.index);
  if (/^\d+$/.test(data) && Number(data) !== index) handlers().onSwap(Number(data), index);
}

function onKeyDown(event, container, handlers) {
  const target = boardKey(event);
  if (!target || event.ctrlKey || event.metaKey || event.altKey) return;
  const index = Number(target.dataset.index);
  if (event.key.startsWith("Arrow")) {
    event.preventDefault();
    return handlers().onNavigate(neighborKey(layouts[container.dataset.layout].keys, index, event.key));
  }
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    handlers().onActivate(index);
  }
}

function bindEvents(container) {
  const handlers = () => handlersByBoard.get(container);
  container.addEventListener("click", (event) => boardKey(event) && handlers().onSelect(Number(boardKey(event).dataset.index)));
  container.addEventListener("dblclick", (event) => boardKey(event) && handlers().onActivate(Number(boardKey(event).dataset.index)));
  container.addEventListener("keydown", (event) => onKeyDown(event, container, handlers));
  container.addEventListener("animationend", (event) => event.target.classList?.remove("flash"));
  container.addEventListener("dragstart", (event) => {
    event.dataTransfer.setData(dragType, boardKey(event)?.dataset.index ?? "");
    event.dataTransfer.effectAllowed = "move";
    boardKey(event)?.classList.add("dragging");
  });
  container.addEventListener("dragend", () => container.querySelectorAll(".dragging, .drop-target").forEach((key) => key.classList.remove("dragging", "drop-target")));
  container.addEventListener("dragover", (event) => {
    if (!boardKey(event)) return;
    event.preventDefault();
    boardKey(event).classList.add("drop-target");
  });
  container.addEventListener("dragleave", (event) => boardKey(event)?.classList.remove("drop-target"));
  container.addEventListener("drop", (event) => onDrop(event, handlers));
}

export function renderBoard(container, view, handlers) {
  if (!handlersByBoard.has(container)) bindEvents(container);
  handlersByBoard.set(container, handlers);
  const wrap = container.parentElement;
  const top = wrap.getBoundingClientRect().top + window.scrollY;
  const { layout, unit } = chooseLayout(wrap.clientWidth - 4, Math.max(320, window.innerHeight - top - boardBottomSpace));
  container.style.setProperty("--u", `${unit}px`);
  container.style.width = `${layout.size.width * unit}px`;
  container.style.height = `${layout.size.height * unit}px`;
  ensureCase(container, layout);
  const focusIndex = view.selected ?? view.cursor ?? 0;
  ensureKeys(container).forEach((element, index) => {
    fillKey(element, view.keymap, view.layer, index);
    placeKey(element, layout.keys[index]);
    updateState(element, index, view, focusIndex);
    if (view.flashKeys.has(index)) restartFlash(element);
  });
}

export function focusKey(container, index) {
  container.querySelector(`.key[data-index="${index}"]`)?.focus({ preventScroll: false });
}
