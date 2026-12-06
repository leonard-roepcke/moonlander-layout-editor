import { describeCached as describeKeycode } from "./describe.js";
import { MAX_LAYERS, withoutLayer } from "./keymap.js";
import { layerPresets, presetKeys } from "./presets.js";
import { layerColor } from "./board.js";
import { thumbnailMarkup } from "./board-svg.js";
import { keyPlaceName } from "./geometry.js";
import { layerReferences, layerStats, referenceLabel } from "./layer-info.js";
import { attachPopover, focusFirstItem, reposition } from "./popover.js";
import { element, icon } from "./ui.js";

const actionsByPanel = new WeakMap();
const menu = { panel: null, container: null, layer: 0, mode: "main", view: null };
const presets = { panel: null };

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
  const tab = element("button", { type: "button", className: "layer-tab" }, [
    element("span", { className: "layer-thumb" }),
    element("span", { className: "layer-meta" }, [element("span", { className: "layer-number", textContent: String(layer) }), element("span", { className: "layer-label", textContent: `Layer ${layer}` })]),
    element("span", { className: "layer-reach" }),
  ]);
  tab.dataset.layer = String(layer);
  const more = element("button", { type: "button", className: "layer-more", ariaLabel: `Layer ${layer} options`, ariaHasPopup: "menu" }, [icon("more")]);
  more.dataset.layer = String(layer);
  const card = element("div", { className: "layer-card" }, [tab, more]);
  card.dataset.layer = String(layer);
  card.style.setProperty("--layer-color", layerColor(layer));
  return card;
}

function updateThumbnail(tab, keys, layer) {
  const signature = keys.join(",");
  if (tab.dataset.keys === signature) return;
  tab.dataset.keys = signature;
  tab.querySelector(".layer-thumb").innerHTML = thumbnailMarkup(keys.map((code) => cellFor(code, layer)));
}

function updateCard(card, keymap, layer, view) {
  const tab = card.querySelector(".layer-tab");
  const reach = reachText(keymap, layer);
  const active = layer === view.layer;
  card.classList.toggle("active", active);
  tab.className = ["layer-tab", active ? "active" : "", view.changedLayers.has(layer) ? "changed" : ""].filter(Boolean).join(" ");
  tab.setAttribute("aria-pressed", String(active));
  tab.setAttribute("aria-label", `Layer ${layer}. ${reach.full.replace(/\n/g, ", ")}. ${layerStats(keymap.layers[layer]).assigned} keys assigned.${active ? " Press again for layer options." : ""}`);
  tab.dataset.tip = `${reach.full}\nShortcut: ${layer}${active ? "\nClick again for options" : ""}`;
  tab.popoverTargetElement = active ? menu.panel : null;
  card.querySelector(".layer-more").popoverTargetElement = menu.panel;
  const reachNode = tab.querySelector(".layer-reach");
  reachNode.textContent = reach.short;
  reachNode.classList.toggle("missing", Boolean(reach.missing));
  updateThumbnail(tab, keymap.layers[layer], layer);
}

function cardAnchor() {
  return menu.container.querySelector(`.layer-card[data-layer="${menu.layer}"]`) ?? menu.container;
}

function referenceOutcome(reference, removed, after) {
  const layer = reference.onLayer > removed ? reference.onLayer - 1 : reference.onLayer;
  const code = after.layers[layer][reference.index];
  return code === "KC_NO" ? "does nothing" : `types ${describeKeycode(code).tap}`;
}

function referenceRow(reference, removed, after) {
  const place = `L${reference.onLayer} · ${keyPlaceName(reference.index)}`;
  return element("li", {}, [
    element("span", { className: "dot", style: `--dot: ${layerColor(reference.onLayer)}` }),
    element("span", { className: "ref-place", textContent: place }),
    element("code", { textContent: reference.code }),
    element("span", { className: "ref-outcome", textContent: `→ ${referenceOutcome(reference, removed, after)}` }),
  ]);
}

function menuButton(className, iconName, label, onClick) {
  const button = element("button", { type: "button", className, role: "menuitem" }, [icon(iconName), element("span", { className: "label", textContent: label })]);
  button.addEventListener("click", onClick);
  return button;
}

function menuHeader(keymap, layer) {
  return element("header", { className: "menu-head" }, [
    element("span", { className: "layer-number", textContent: String(layer), style: `--layer-color: ${layerColor(layer)}` }),
    element("span", { className: "menu-head-text" }, [element("strong", { textContent: `Layer ${layer}` }), element("span", { textContent: reachText(keymap, layer).short })]),
  ]);
}

function mainMenu(keymap, layer) {
  const only = keymap.layers.length <= 1;
  const remove = menuButton("danger", "trash", `Delete layer ${layer}`, () => showMode("confirm"));
  remove.disabled = only;
  const hint = only ? element("p", { className: "menu-note", textContent: "A layout needs at least one layer." }) : null;
  return [menuHeader(keymap, layer), remove, hint];
}

function shiftNote(keymap, layer) {
  const higher = keymap.layers.length - 1 - layer;
  if (!higher) return "";
  return higher === 1 ? ` Layer ${layer + 1} becomes layer ${layer}.` : ` Layers ${layer + 1}–${keymap.layers.length - 1} move down by one.`;
}

function confirmMenu(keymap, layer, actions) {
  const references = layerReferences(keymap, layer);
  const after = withoutLayer(keymap, layer);
  const list = references.length ? element("ul", { className: "ref-list" }, references.map((reference) => referenceRow(reference, layer, after))) : null;
  const intro = references.length ? `${references.length} key${references.length === 1 ? "" : "s"} lead${references.length === 1 ? "s" : ""} here and will change:` : "No other key leads to this layer.";
  const cancel = menuButton("ghost", "x", "Cancel", () => showMode("main"));
  const confirm = menuButton("confirm-delete", "trash", `Delete layer ${layer}`, () => {
    menu.panel.hidePopover();
    actions.onDelete(layer);
  });
  confirm.dataset.autofocus = "";
  return [
    element("header", { className: "menu-head danger-head" }, [icon("alert"), element("span", { className: "menu-head-text" }, [element("strong", { textContent: `Delete layer ${layer}?` }), element("span", { textContent: `Undo brings it back.${shiftNote(keymap, layer)}` })])]),
    element("p", { className: "menu-note", textContent: intro }),
    list,
    element("div", { className: "menu-actions" }, [cancel, confirm]),
  ];
}

function renderMenu() {
  const actions = actionsByPanel.get(menu.container);
  const content = menu.mode === "confirm" ? confirmMenu(menu.view.keymap, menu.layer, actions) : mainMenu(menu.view.keymap, menu.layer);
  menu.panel.replaceChildren(...content.filter(Boolean));
  menu.panel.classList.toggle("confirming", menu.mode === "confirm");
}

function showMode(mode) {
  menu.mode = mode;
  renderMenu();
  reposition(menu.panel, cardAnchor());
  focusFirstItem(menu.panel);
}

function ensureMenu(container) {
  menu.container = container;
  if (menu.panel) return;
  menu.panel = element("div", { id: "layer-menu", className: "popover menu layer-menu", role: "menu", ariaLabel: "Layer options" });
  menu.panel.popover = "auto";
  document.body.append(menu.panel);
  attachPopover(menu.panel, { anchor: cardAnchor, onOpen: renderMenu });
  menu.panel.addEventListener("beforetoggle", (event) => event.newState === "closed" && (menu.mode = "main"));
}

function onCardClick(event, actions) {
  const target = event.target.closest?.(".layer-tab, .layer-more");
  if (!target) return;
  const layer = Number(target.dataset.layer);
  if (target.matches(".layer-tab:not(.active)")) {
    event.preventDefault();
    return actions().onSwitch(layer);
  }
  menu.layer = layer;
  menu.mode = "main";
}

function presetOption(preset, view) {
  const newLayer = view.keymap.layers.length;
  const keys = presetKeys(preset.id, view.keymap.layers[view.layer]);
  const title = preset.id === "copy" ? `Copy of layer ${view.layer}` : preset.title;
  const preview = element("span", { className: "preset-thumb", innerHTML: thumbnailMarkup(keys.map((code) => cellFor(code, newLayer))) });
  const option = element("button", { type: "button", className: "preset-option", role: "menuitem" }, [preview, element("span", { className: "preset-text" }, [element("strong", { textContent: title }), element("span", { textContent: preset.hint })])]);
  option.dataset.preset = preset.id;
  option.addEventListener("click", () => {
    presets.panel.hidePopover();
    actionsByPanel.get(menu.container).onAdd(preset.id);
  });
  return option;
}

function renderPresets() {
  const view = menu.view;
  const heading = element("p", { className: "menu-label", textContent: `New layer ${view.keymap.layers.length}` });
  presets.panel.replaceChildren(heading, ...layerPresets.map((preset) => presetOption(preset, view)));
}

function ensurePresetMenu() {
  if (presets.panel) return;
  presets.panel = element("div", { id: "preset-menu", className: "popover menu preset-menu", role: "menu", ariaLabel: "New layer" });
  presets.panel.popover = "auto";
  document.body.append(presets.panel);
  attachPopover(presets.panel, { anchor: () => menu.container.querySelector(".layer-new"), onOpen: renderPresets });
}

function addButton() {
  ensurePresetMenu();
  const add = element("button", { type: "button", className: "layer-new", ariaLabel: "Add layer", ariaHasPopup: "menu" }, [icon("plus")]);
  add.popoverTargetElement = presets.panel;
  return add;
}

function buildPanel(container) {
  const actions = () => actionsByPanel.get(container);
  const cards = element("div", { className: "layer-cards" });
  cards.addEventListener("click", (event) => onCardClick(event, actions));
  cards.addEventListener("mouseover", (event) => event.target.closest?.(".layer-card") && actions().onHighlight(Number(event.target.closest(".layer-card").dataset.layer)));
  cards.addEventListener("mouseleave", () => actions().onHighlight(null));
  container.replaceChildren(cards);
}

function ensureCards(container, layerCount) {
  const holder = container.querySelector(".layer-cards");
  const cards = [...holder.querySelectorAll(".layer-card")];
  if (cards.length === layerCount) return cards;
  const created = [...Array(layerCount).keys()].map(emptyCard);
  holder.replaceChildren(...created, addButton());
  return created;
}

function updateAddButton(container, layerCount) {
  const add = container.querySelector(".layer-new");
  add.disabled = layerCount >= MAX_LAYERS;
  add.dataset.tip = add.disabled ? `At most ${MAX_LAYERS} layers` : `Add layer ${layerCount}`;
}

export function renderLayers(container, view, actions) {
  ensureMenu(container);
  if (!actionsByPanel.has(container)) buildPanel(container);
  actionsByPanel.set(container, actions);
  menu.view = view;
  ensureCards(container, view.keymap.layers.length).forEach((card, layer) => updateCard(card, view.keymap, layer, view));
  updateAddButton(container, view.keymap.layers.length);
  if (menu.panel.matches(":popover-open") && menu.layer >= view.keymap.layers.length) menu.panel.hidePopover();
}

export function confirmLayerDeletion(layer) {
  if (!menu.panel || !menu.view || menu.view.keymap.layers.length <= 1) return;
  if (menu.panel.matches(":popover-open")) menu.panel.hidePopover();
  menu.layer = layer;
  menu.mode = "confirm";
  menu.panel.showPopover();
}
