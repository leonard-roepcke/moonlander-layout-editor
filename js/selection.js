const snapDistance = 0.6;

export function toggledSelection(selection, index) {
  return selection.includes(index) ? selection.filter((selected) => selected !== index) : [...selection, index].sort((first, second) => first - second);
}

export function mergedSelection(selection, indices) {
  return [...new Set([...selection, ...indices])].sort((first, second) => first - second);
}

function overlaps(box, rect) {
  return box.left < rect.right && box.right > rect.left && box.top < rect.bottom && box.bottom > rect.top;
}

export function keysInRect(boxes, rect) {
  return boxes.flatMap((box, index) => (overlaps(box, rect) ? [index] : []));
}

function nearestKey(centers, point) {
  let best = { index: -1, distance: Infinity };
  centers.forEach((center, index) => {
    const distance = Math.hypot(center.x - point.x, center.y - point.y);
    if (distance < best.distance) best = { index, distance };
  });
  return best;
}

function targetsFor(centers, selection, delta) {
  return selection.map((source) => {
    const found = nearestKey(centers, { x: centers[source].x + delta.x, y: centers[source].y + delta.y });
    return found.distance <= snapDistance ? found.index : -1;
  });
}

function vacatedSpotFor(displaced, sourceByTarget) {
  let spot = sourceByTarget.get(displaced);
  while (sourceByTarget.has(spot)) spot = sourceByTarget.get(spot);
  return spot;
}

export function groupMoves(centers, selection, from, to) {
  const delta = { x: centers[to].x - centers[from].x, y: centers[to].y - centers[from].y };
  const targets = targetsFor(centers, selection, delta);
  if (targets.includes(-1)) return { error: "Some keys would land outside the keyboard" };
  if (new Set(targets).size !== targets.length) return { error: "Two keys would land on the same spot" };
  const sourceByTarget = new Map(targets.map((target, position) => [target, selection[position]]));
  const moves = selection.map((source, position) => ({ from: source, to: targets[position] }));
  const displaced = targets.filter((target) => !selection.includes(target));
  return { moves: [...moves, ...displaced.map((target) => ({ from: target, to: vacatedSpotFor(target, sourceByTarget) }))], targets };
}

export function applyMoves(keys, moves) {
  const next = [...keys];
  moves.forEach((move) => (next[move.to] = keys[move.from]));
  return next;
}
