import { boardMarkup } from "./board-svg.js";
import { hexToHsv, hsvToHex } from "./colors.js";
import { effectById, effects, maxBrightness } from "./lighting.js";
import { createLedAnimator } from "./lighting-preview.js";
import { element, icon } from "./ui.js";

const rippleColorChoices = [["white", "White"], ["complementary", "Complementary"], ["custom", "Custom"]];

function cloneSettings(settings) {
  return { ...settings, enabled: [...settings.enabled], ripple: { ...settings.ripple } };
}

function section(title, children, className = "") {
  return element("section", { className: `lighting-section ${className}` }, [element("h3", { textContent: title }), ...children]);
}

function switchRow(label, hint, checked, onToggle, id) {
  const toggle = element("button", { type: "button", className: "switch-row", id }, [element("span", { className: "switch-text" }, [element("span", { textContent: label }), hint ? element("small", { textContent: hint }) : null]), element("span", { className: "switch", ariaHidden: "true" })]);
  toggle.setAttribute("role", "switch");
  toggle.setAttribute("aria-checked", String(checked));
  toggle.addEventListener("click", () => {
    const next = toggle.getAttribute("aria-checked") !== "true";
    toggle.setAttribute("aria-checked", String(next));
    onToggle(next);
  });
  return toggle;
}

function rangeRow(label, { min, max, value, format, id }, onInput) {
  const output = element("output", { textContent: format(value) });
  const input = element("input", { type: "range", min: String(min), max: String(max), value: String(value), id });
  input.addEventListener("input", () => {
    output.textContent = format(Number(input.value));
    onInput(Number(input.value));
  });
  return element("label", { className: "range-row" }, [element("span", { textContent: label }), input, output]);
}

function effectSelect(draft, onChange) {
  const groups = [...new Set(effects.map((effect) => effect.group))].map((group) => {
    const options = effects.filter((effect) => effect.group === group).map((effect) => element("option", { value: effect.id, textContent: effect.name, selected: effect.id === draft.effect }));
    return element("optgroup", { label: group }, options);
  });
  const select = element("select", { id: "lighting-effect", ariaLabel: "Effect at power-up" }, groups);
  select.addEventListener("change", () => onChange(select.value));
  return select;
}

function effectColor(draft, onChange) {
  const input = element("input", { type: "color", id: "lighting-color", value: hsvToHex([draft.hue, draft.saturation, 255]), ariaLabel: "Effect color" });
  input.addEventListener("input", () => onChange(hexToHsv(input.value)));
  return input;
}

function extraEffects(draft, onToggle) {
  const chips = effects.filter((effect) => !effect.builtIn).map((effect) => {
    const box = element("input", { type: "checkbox", checked: draft.enabled.includes(effect.id) || draft.effect === effect.id, disabled: draft.effect === effect.id });
    box.dataset.effect = effect.id;
    box.addEventListener("change", () => onToggle(effect.id, box.checked));
    return element("label", { className: "effect-chip" }, [box, element("span", { textContent: effect.name })]);
  });
  return element("details", { className: "extra-effects" }, [element("summary", { textContent: `Also on the effect key (${draft.enabled.length})` }), element("div", { className: "effect-chips" }, chips)]);
}

function rippleColorRow(draft, refresh) {
  const custom = element("input", { type: "color", value: hsvToHex([draft.ripple.hue, draft.ripple.saturation || 255, 255]), ariaLabel: "Ripple color", id: "ripple-custom" });
  custom.hidden = draft.ripple.color !== "custom";
  custom.addEventListener("input", () => {
    const [hue, saturation] = hexToHsv(custom.value);
    Object.assign(draft.ripple, { hue, saturation });
    refresh();
  });
  const buttons = rippleColorChoices.map(([value, label]) => {
    const choice = element("button", { type: "button", textContent: label, className: draft.ripple.color === value ? "active" : "" });
    choice.dataset.rippleColor = value;
    choice.setAttribute("aria-pressed", String(draft.ripple.color === value));
    choice.addEventListener("click", () => {
      draft.ripple.color = value;
      buttons.forEach((other) => other.setAttribute("aria-pressed", String(other === choice)));
      buttons.forEach((other) => other.classList.toggle("active", other === choice));
      custom.hidden = value !== "custom";
      refresh();
    });
    return choice;
  });
  return element("div", { className: "ripple-colors" }, [element("div", { className: "segmented" }, buttons), custom]);
}

function rippleSection(draft, refresh) {
  const details = element("div", { className: "ripple-details", hidden: !draft.ripple.enabled }, [
    rippleColorRow(draft, refresh),
    rangeRow("Speed", { min: 2, max: 14, value: draft.ripple.speed, format: (value) => `${value}`, id: "ripple-speed" }, (value) => ((draft.ripple.speed = value), refresh())),
    rangeRow("Width", { min: 8, max: 48, value: draft.ripple.width, format: (value) => `${value}`, id: "ripple-width" }, (value) => ((draft.ripple.width = value), refresh())),
    switchRow("Only on lit keys", "Unlit keys stay dark", draft.ripple.skipUnlit, (on) => ((draft.ripple.skipUnlit = on), refresh()), "ripple-skip"),
  ]);
  const toggle = switchRow("Ripple on key press", "A ring of light spreads from every key you press", draft.ripple.enabled, (on) => {
    draft.ripple.enabled = on;
    details.hidden = !on;
    refresh();
  }, "ripple-toggle");
  return section("Ripple", [toggle, details], "ripple");
}

function effectSection(draft, refresh, rebuild) {
  const color = effectColor(draft, ([hue, saturation]) => ((draft.hue = hue), (draft.saturation = saturation), refresh()));
  const select = effectSelect(draft, (id) => {
    draft.effect = id;
    draft.enabled = draft.enabled.filter((other) => other !== id);
    rebuild();
  });
  const extras = extraEffects(draft, (id, on) => {
    draft.enabled = on ? [...draft.enabled, id] : draft.enabled.filter((other) => other !== id);
    extrasSummary(extras, draft);
  });
  const tip = effectById(draft.effect).reactive ? element("p", { className: "lighting-hint", textContent: "Reacts to typing: click keys in the preview." }) : null;
  return section("Effect", [element("div", { className: "effect-row" }, [select, color]), tip, extras]);
}

function extrasSummary(details, draft) {
  details.querySelector("summary").textContent = `Also on the effect key (${draft.enabled.length})`;
}

function generalSection(draft, refresh) {
  const percent = (value) => `${Math.round((value / maxBrightness) * 100)}%`;
  const timeout = element("input", { type: "number", min: "0", max: "120", value: String(draft.timeout), id: "lighting-timeout", ariaLabel: "Turn off after minutes" });
  timeout.addEventListener("input", () => (draft.timeout = Math.max(0, Math.min(120, Number(timeout.value) || 0))));
  return section("Behaviour", [
    rangeRow("Speed", { min: 0, max: 255, value: draft.speed, format: (value) => `${value}`, id: "lighting-speed" }, (value) => ((draft.speed = value), refresh())),
    rangeRow("Brightness", { min: 10, max: maxBrightness, value: draft.brightness, format: percent, id: "lighting-brightness" }, (value) => ((draft.brightness = value), refresh())),
    element("label", { className: "range-row timeout-row" }, [element("span", { textContent: "Turn off after" }), timeout, element("output", { textContent: "min · 0 = never" })]),
    switchRow("Layer colors", "Show each layer's key colors", draft.layerColors, (on) => ((draft.layerColors = on), refresh()), "lighting-layer-colors"),
    switchRow("Use these at every power-up", "Otherwise the keyboard keeps what you last set with its lighting keys", draft.applyOnBoot, (on) => (draft.applyOnBoot = on), "lighting-apply-boot"),
  ]);
}

function previewPane(onHit) {
  const cells = Array.from({ length: 72 }, () => ({ kind: "led" }));
  const board = element("div", { className: "lighting-preview", innerHTML: boardMarkup(cells, { className: "lighting-board", keyClass: "led", label: "Lighting preview: click keys to try reactive effects" }) });
  board.addEventListener("pointerdown", (event) => {
    const keys = [...board.querySelectorAll(".led-key")];
    const index = keys.indexOf(event.target.closest(".led-key"));
    if (index >= 0) onHit(index);
  });
  return element("div", { className: "preview-pane" }, [board, element("p", { className: "preview-caption" }, [icon("keyboard"), element("span", { textContent: "Click keys to try it" })])]);
}

function paintPreview(pane, colors) {
  pane.querySelectorAll(".led-key").forEach((rect, index) => {
    rect.style.fill = colors[index] ?? "";
    rect.classList.toggle("glow", Boolean(colors[index]));
  });
}

export function createLightingDialog({ dialog, getPreview, loadSettings, save }) {
  let draft = null;
  let animator = null;
  let pane = null;

  function refresh() {
    animator?.refresh();
  }

  function build() {
    const focusedId = dialog.contains(document.activeElement) ? document.activeElement.id : "";
    const form = element("div", { className: "lighting-form" }, [effectSection(draft, refresh, build), generalSection(draft, refresh), rippleSection(draft, refresh)]);
    const saveButton = element("button", { type: "button", className: "primary", id: "lighting-save" }, [icon("tick"), "Save"]);
    saveButton.addEventListener("click", async () => {
      saveButton.disabled = true;
      const saved = await save(cloneSettings(draft)).catch(() => false);
      saveButton.disabled = false;
      if (saved !== false) dialog.close();
    });
    const cancel = element("button", { type: "button", className: "ghost", textContent: "Cancel" });
    cancel.addEventListener("click", () => dialog.close());
    const foot = element("footer", { className: "lighting-foot" }, [element("span", { className: "lighting-note", textContent: "Saved to config.h and keymap.c · rebuilds automatically" }), cancel, saveButton]);
    pane ??= previewPane((index) => animator.hit(index));
    dialog.querySelector(".lighting-body").replaceChildren(pane, form);
    dialog.querySelector(".lighting-foot")?.remove();
    dialog.append(foot);
    if (focusedId) dialog.querySelector(`#${CSS.escape(focusedId)}`)?.focus();
    refresh();
  }

  dialog.addEventListener("close", () => animator?.stop());

  async function open() {
    draft = cloneSettings(await loadSettings());
    animator ??= createLedAnimator({ getState: () => ({ ...getPreview(), settings: draft }), paint: (colors) => paintPreview(pane, colors) });
    build();
    if (!dialog.open) dialog.showModal();
    animator.start();
  }

  return { open };
}
