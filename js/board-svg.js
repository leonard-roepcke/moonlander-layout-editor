import { keyCenter, layouts } from "./geometry.js";

const caseInset = 0.06;

function round(value) {
  return Math.round(value * 1000) / 1000;
}

function pointList(points) {
  return points.map((point) => `${round(point.x)},${round(point.y)}`).join(" ");
}

function casePolygons(layout, className, extra) {
  const width = round(2 * (layout.padding - caseInset) + extra);
  return layout.outlines.map((outline) => `<polygon class="${className}" points="${pointList(outline)}" stroke-width="${width}"/>`).join("");
}

export function caseMarkup(layout, gradientId) {
  const defs = gradientId ? `<defs><linearGradient id="${gradientId}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="case-top"/><stop offset="1" class="case-bottom"/></linearGradient></defs>` : "";
  const fill = gradientId ? ` style="--case-fill: url(#${gradientId})"` : "";
  return `${defs}<g class="case-shapes"${fill}>${casePolygons(layout, "case-edge", 0.05)}${casePolygons(layout, "case-body", 0)}</g>`;
}

function keyTransform(key) {
  if (!key.angle) return "";
  const center = keyCenter(key);
  return ` transform="rotate(${key.angle} ${round(center.x)} ${round(center.y)})"`;
}

function keyRect(key, inset, className, style) {
  const attributes = `x="${round(key.x + inset)}" y="${round(key.y + inset)}" width="${round(key.width - 2 * inset)}" height="${round(key.height - 2 * inset)}" rx="${round(0.16 - inset / 2)}"`;
  return `<rect class="${className}" ${attributes}${keyTransform(key)}${style ? ` style="${style}"` : ""}/>`;
}

function svgOpen(layout, className, label) {
  const { width, height } = layout.size;
  const labelling = label ? `role="img" aria-label="${label}"` : `aria-hidden="true"`;
  return `<svg class="${className}" viewBox="0 0 ${round(width)} ${round(height)}" ${labelling}>`;
}

export function thumbnailMarkup(cells) {
  const layout = layouts.split;
  const keys = layout.keys.map((key, index) => keyRect(key, 0.09, `thumb-key ${cells[index].kind}`, cells[index].color ? `--cell: ${cells[index].color}` : "")).join("");
  return `${svgOpen(layout, "thumbnail")}${caseMarkup(layout, "")}${keys}</svg>`;
}

function heroLabel(key, text, className) {
  if (!text) return "";
  const center = keyCenter(key);
  return `<text class="${className}" x="${round(center.x)}" y="${round(center.y + 0.1)}"${keyTransform(key)}>${text}</text>`;
}

export function boardMarkup(cells, { className, keyClass, label }) {
  const layout = layouts.split;
  const keys = layout.keys.map((key, index) => keyRect(key, 0.06, `${keyClass}-key ${cells[index].kind}`, cells[index].color ? `--cell: ${cells[index].color}` : "") + heroLabel(key, cells[index].label, `${keyClass}-label ${cells[index].kind}`)).join("");
  return `${svgOpen(layout, className, label)}${caseMarkup(layout, `${keyClass}-case-gradient`)}${keys}</svg>`;
}

export function heroMarkup(cells) {
  return boardMarkup(cells, { className: "hero-board", keyClass: "hero", label: "Illustration of the split Moonlander keyboard" });
}
