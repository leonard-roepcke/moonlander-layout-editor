import { describeCached as describeKeycode, parseCached as parseKeycode } from "./describe.js";
import { keyPlaceName } from "./geometry.js";

const verbs = { MO: "Hold", TG: "Toggle", TO: "Go to", TT: "Tap-toggle", OSL: "One-shot", DF: "Default" };

export function layerReferences(keymap, layer) {
  return keymap.layers.flatMap((keys, onLayer) =>
    keys.flatMap((code, index) => {
      if (onLayer === layer) return [];
      const node = parseKeycode(code);
      return node.layer === layer && (node.kind === "layer" || node.kind === "layertap") ? [{ onLayer, index, code, node }] : [];
    }),
  );
}

export function referenceLabel(reference) {
  const place = keyPlaceName(reference.index).toLowerCase();
  if (reference.node.kind === "layertap") return `Hold ${describeKeycode(reference.code).tap} on L${reference.onLayer}`;
  return `${verbs[reference.node.fn]} key on L${reference.onLayer} (${place})`;
}

export function layerStats(keys) {
  const kinds = keys.map((code) => describeKeycode(code).kind);
  const transparent = kinds.filter((kind) => kind === "transparent").length;
  const disabled = kinds.filter((kind) => kind === "none").length;
  return { assigned: keys.length - transparent - disabled, transparent, disabled };
}
