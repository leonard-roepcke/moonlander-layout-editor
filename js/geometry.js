const stagger = [0.5, 0.5, 0.25, 0, 0.25, 0.375, 0.5];
const halfGap = 2.6;
const rightStart = 7 + halfGap;
const totalWidth = rightStart + 7;
const thumbAngle = 25;
const thumbOrigin = { x: 5.4, y: 4.5 };
const casePadding = 0.34;
const stackGap = 0.9;

function leftKey(row, col) {
  return { x: col, y: row + stagger[col], width: 1, height: 1, angle: 0 };
}

function rightKey(row, position) {
  return { x: rightStart + position, y: row + stagger[6 - position], width: 1, height: 1, angle: 0 };
}

function mirrorX(key) {
  return { ...key, x: totalWidth - key.x - key.width, angle: -key.angle };
}

function thumbKey(localX, localY, width) {
  const radians = (thumbAngle * Math.PI) / 180;
  const centerX = thumbOrigin.x + localX * Math.cos(radians) - localY * Math.sin(radians);
  const centerY = thumbOrigin.y + localX * Math.sin(radians) + localY * Math.cos(radians);
  return { x: centerX - width / 2, y: centerY - 0.5, width, height: 1, angle: thumbAngle, thumb: true };
}

const leftRedKey = thumbKey(1, 0.5, 2);
const leftThumbs = [0.5, 1.5, 2.5].map((localX) => thumbKey(localX, 1.5, 1));

function rowKeys(row, leftCols, rightPositions) {
  return [...leftCols.map((col) => leftKey(row, col)), ...rightPositions.map((position) => rightKey(row, position))];
}

const allCols = [0, 1, 2, 3, 4, 5, 6];

const baseKeys = [
  ...rowKeys(0, allCols, allCols),
  ...rowKeys(1, allCols, allCols),
  ...rowKeys(2, allCols, allCols),
  ...rowKeys(3, [0, 1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 6]),
  ...rowKeys(4, [0, 1, 2, 3, 4], []),
  leftRedKey,
  mirrorX(leftRedKey),
  ...rowKeys(4, [], [2, 3, 4, 5, 6]),
  ...leftThumbs,
  ...leftThumbs.map(mirrorX).reverse(),
].map((key, index) => ({ ...key, index }));

export const sideOfKey = baseKeys.map((key) => (key.x + key.width / 2 < totalWidth / 2 ? "left" : "right"));

export function keyCenter(key) {
  return { x: key.x + key.width / 2, y: key.y + key.height / 2 };
}

export function keyCorners(key) {
  const center = keyCenter(key);
  const radians = (key.angle * Math.PI) / 180;
  const offsets = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  return offsets.map(([signX, signY]) => {
    const dx = (signX * key.width) / 2;
    const dy = (signY * key.height) / 2;
    return { x: center.x + dx * Math.cos(radians) - dy * Math.sin(radians), y: center.y + dx * Math.sin(radians) + dy * Math.cos(radians) };
  });
}

function cross(origin, first, second) {
  return (first.x - origin.x) * (second.y - origin.y) - (first.y - origin.y) * (second.x - origin.x);
}

function halfHull(points) {
  const hull = [];
  for (const point of points) {
    while (hull.length >= 2 && cross(hull.at(-2), hull.at(-1), point) <= 0) hull.pop();
    hull.push(point);
  }
  return hull.slice(0, -1);
}

export function convexHull(points) {
  const sorted = [...points].sort((first, second) => first.x - second.x || first.y - second.y);
  return [...halfHull(sorted), ...halfHull([...sorted].reverse())];
}

function bounds(points) {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

function translated(key, dx, dy) {
  return { ...key, x: key.x + dx, y: key.y + dy };
}

function isLeft(key) {
  return sideOfKey[key.index] === "left";
}

function stackedKeys(keys) {
  const left = bounds(keys.filter(isLeft).flatMap(keyCorners));
  const right = bounds(keys.filter((key) => !isLeft(key)).flatMap(keyCorners));
  return keys.map((key) => (isLeft(key) ? key : translated(key, left.minX - right.minX, left.maxY + stackGap - right.minY)));
}

const outlineGroups = [
  (key) => isLeft(key) && !key.thumb,
  (key) => isLeft(key) && key.thumb,
  (key) => !isLeft(key) && !key.thumb,
  (key) => !isLeft(key) && key.thumb,
];

function buildLayout(name, keys) {
  const box = bounds(keys.flatMap(keyCorners));
  const placed = keys.map((key) => translated(key, casePadding - box.minX, casePadding - box.minY));
  const size = { width: box.maxX - box.minX + 2 * casePadding, height: box.maxY - box.minY + 2 * casePadding };
  const outlines = outlineGroups.map((group) => convexHull(placed.filter(group).flatMap(keyCorners)));
  return { name, keys: placed, size, outlines, padding: casePadding };
}

export const layouts = { split: buildLayout("split", baseKeys), stacked: buildLayout("stacked", stackedKeys(baseKeys)) };

export const keyPositions = layouts.split.keys;

export const boardSize = layouts.split.size;

export const fingerOfKey = baseKeys.map((key) => {
  if (key.thumb) return "thumb";
  const center = key.x + key.width / 2;
  const fromEdge = center < totalWidth / 2 ? center : totalWidth - center;
  if (fromEdge < 2) return "pinky";
  if (fromEdge < 3) return "ring";
  if (fromEdge < 4) return "middle";
  return "index";
});

export function keyPlaceName(index) {
  return `${sideOfKey[index] === "left" ? "Left" : "Right"} ${fingerOfKey[index]}`;
}

const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function candidate(from, key, [dirX, dirY]) {
  const center = keyCenter(key);
  const dx = center.x - from.x;
  const dy = center.y - from.y;
  return { index: key.index, along: dx * dirX + dy * dirY, across: Math.abs(dx * dirY - dy * dirX) };
}

export function neighborKey(keys, index, arrow) {
  const direction = directions[arrow];
  if (!direction) return index;
  const from = keyCenter(keys[index]);
  const candidates = keys.map((key) => candidate(from, key, direction)).filter((option) => option.along > 0.3);
  if (!candidates.length) return index;
  const score = (option) => option.along + option.across * 2.2;
  return candidates.reduce((best, option) => (score(option) < score(best) ? option : best)).index;
}
