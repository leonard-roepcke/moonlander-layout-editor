#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { parseKeymap, serializeKeymap, withKey, withSwappedKeys } from "../js/keymap.js";
import { describeKeycode } from "../js/keycode.js";

const usage = `Usage:
  keymap.mjs <keymap.c> show [layer]          print layers as a grid with key numbers
  keymap.mjs <keymap.c> list [layer]          print "layer index keycode" lines
  keymap.mjs <keymap.c> set <layer> <index> <KEYCODE>
  keymap.mjs <keymap.c> swap <layer> <index> <index>`;

const rowLengths = [14, 14, 14, 12, 12, 6];
const cellWidth = 12;

function cell(text) {
  return text.length > cellWidth - 1 ? `${text.slice(0, cellWidth - 2)}…` : text.padEnd(cellWidth - 1);
}

function label(keycode) {
  const description = describeKeycode(keycode);
  return description.hold ? `${description.tap}/${description.hold}` : description.tap;
}

function formatGrid(keys) {
  const lines = [];
  let offset = 0;
  for (const length of rowLengths) {
    const indexes = Array.from({ length }, (_, i) => offset + i);
    const half = length / 2;
    const side = (items) => items.map((index) => cell(`${index}:${label(keys[index])}`)).join(" ");
    const padding = " ".repeat(cellWidth * (7 - half));
    lines.push(`${side(indexes.slice(0, half))} ${padding}  |  ${padding}${side(indexes.slice(half))}`);
    offset += length;
  }
  return lines.join("\n");
}

function show(keymap, layerArgument) {
  const layers = layerArgument === undefined ? keymap.layers.map((_, i) => i) : [Number(layerArgument)];
  return layers.map((layer) => `Layer ${layer}\n${formatGrid(keymap.layers[layer])}`).join("\n\n");
}

function list(keymap, layerArgument) {
  return keymap.layers
    .flatMap((keys, layer) => keys.map((keycode, index) => ({ layer, index, keycode })))
    .filter((entry) => layerArgument === undefined || entry.layer === Number(layerArgument))
    .map((entry) => `${entry.layer} ${entry.index} ${entry.keycode}`)
    .join("\n");
}

function checkedPosition(keymap, layer, index) {
  if (!keymap.layers[layer]) throw new Error(`No layer ${layer}`);
  if (!(index >= 0 && index < 72)) throw new Error(`Key index must be 0-71, got ${index}`);
}

function run(args) {
  const [path, command, ...rest] = args;
  if (!path || !command) return usage;
  const keymap = parseKeymap(readFileSync(path, "utf8"));
  if (command === "show") return show(keymap, rest[0]);
  if (command === "list") return list(keymap, rest[0]);
  const [layer, first, value] = [Number(rest[0]), Number(rest[1]), rest.slice(2).join(" ")];
  checkedPosition(keymap, layer, first);
  if (command === "set") {
    writeFileSync(path, serializeKeymap(withKey(keymap, layer, first, value)));
    return `L${layer} #${first}: ${keymap.layers[layer][first]} -> ${value}`;
  }
  if (command === "swap") {
    checkedPosition(keymap, layer, Number(value));
    writeFileSync(path, serializeKeymap(withSwappedKeys(keymap, layer, first, Number(value))));
    return `L${layer}: swapped #${first} and #${value}`;
  }
  return usage;
}

try {
  console.log(run(process.argv.slice(2)));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
