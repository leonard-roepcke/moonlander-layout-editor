import { describeCached as describeKeycode } from "./describe.js";
import { MAX_LAYERS } from "./keymap.js";
import { layerColor } from "./board.js";
import { thumbnailMarkup } from "./board-svg.js";
import { layerReferences, layerStats, referenceLabel } from "./layer-info.js";
import { element } from "./ui.js";

const actionsByPanel = new WeakMap();

function cellFor(code, layer) {
  const description = describeKeycode(code);
  if (description.kind === "transparent" || description.kind === "none") return { kind: description.kind };
  if (description.layer !== undefined) return { kind: "target", color: layerColor(description.layer) };
  return { kind: "filled", color: layerColor(layer) };
}

function reachText(keymap, layer) {
  if (layer === 0) return { short: "Base layer", full: "Base layer: active when no other layer is on" };
  const labels = layerReferences(keymap, layer).map(referenceLabel);
  if (!labels.length) return { short: "No key leads here", full: "No key switches to this layer yet", missing: true };
  const extra = labels.length > 1 ? ` +${labels.length - 1}` : "";
  return { short: `${labels[0]}${extra}`, full: `Reached by:\n${labels.join("\n")}` };
}

function emptyCard(layer) {
  const card = element("button", { type: "button", className: "layer-tab" }, [
    element("span", { className: "layer-thumb" }),
    element("span", { className: "layer-meta" }, [element("span", { className: "layer-number", textContent: String(layer) }), element("span", { className: "layer-label", textContent: `Layer ${layer}` })]),
    element("span", { className: "layer-reach" }),
  ]);
  card.dataset.layer = String(layer);
  card.style.setProperty("--layer-color", layerColor(layer));
  return card;
}

function updateThumbnail(card, keys, layer) {
  const signature = keys.join(",");
  if (card.dataset.keys === signature) return;
  card.dataset.keys = signature;
  card.querySelector(".layer-thumb").innerHTML = thumbnailMarkup(keys.map((code) => cellFor(code, layer)));
}

function updateCard(card, keymap, layer, view) {
  const reach = reachText(keymap, layer);
  const active = layer === view.layer;
  card.className = ["layer-tab", active ? "active" : "", view.changedLayers.has(layer) ? "changed" : ""].filter(Boolean).join(" ");
  card.setAttribute("aria-pressed", String(active));
  card.setAttribute("aria-label", `Layer ${layer}. ${reach.full.replace(/\n/g, ", ")}. ${layerStats(keymap.layers[layer]).assigned} keys assigned.`);
  card.dataset.tip = `${reach.full}\nShortcut: ${layer}`;
  const reachNode = card.querySelector(".layer-reach");
  reachNode.textContent = reach.short;
  reachNode.classList.toggle("missing", Boolean(reach.missing));
  updateThumbnail(card, keymap.layers[layer], layer);
}

function layerControls(actions) {
  const add = element("button", { type: "button", className: "layer-add", textContent: "+ Layer" });
  add.addEventListener("click", () => actions().onAdd());
  const remove = element("button", { type: "button", className: "layer-remove danger", textContent: "− Last layer" });
  remove.addEventListener("click", () => actions().onRemoveLast());
  return element("div", { className: "layer-controls" }, [add, remove]);
}

function updateControls(container, layerCount) {
  const add = container.querySelector(".layer-add");
  const remove = container.querySelector(".layer-remove");
  add.disabled = layerCount >= MAX_LAYERS;
  add.dataset.tip = add.disabled ? `At most ${MAX_LAYERS} layers` : "Add an empty layer (all keys transparent)";
  remove.disabled = layerCount <= 1;
  remove.dataset.tip = `Delete layer ${layerCount - 1}`;
}

function cardOf(event) {
  return event.target.closest?.(".layer-tab");
}

function buildPanel(container) {
  const actions = () => actionsByPanel.get(container);
  const cards = element("div", { className: "layer-cards" });
  cards.addEventListener("click", (event) => cardOf(event) && actions().onSwitch(Number(cardOf(event).dataset.layer)));
  cards.addEventListener("mouseover", (event) => cardOf(event) && actions().onHighlight(Number(cardOf(event).dataset.layer)));
  cards.addEventListener("mouseleave", () => actions().onHighlight(null));
  container.replaceChildren(cards, layerControls(actions));
}

function ensureCards(container, layerCount) {
  const holder = container.querySelector(".layer-cards");
  if (holder.children.length !== layerCount) holder.replaceChildren(...[...Array(layerCount).keys()].map(emptyCard));
  return [...holder.children];
}

export function renderLayers(container, view, actions) {
  if (!actionsByPanel.has(container)) buildPanel(container);
  actionsByPanel.set(container, actions);
  ensureCards(container, view.keymap.layers.length).forEach((card, layer) => updateCard(card, view.keymap, layer, view));
  updateControls(container, view.keymap.layers.length);
}
