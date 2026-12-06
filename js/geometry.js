const stagger = [0.5, 0.5, 0.25, 0, 0.25, 0.375, 0.5];
const halfGap = 2.2;
const rightStart = 7 + halfGap;

function leftKey(row, col) {
  return { x: col, y: row + stagger[col], width: 1, height: 1, angle: 0 };
}

function rightKey(row, position) {
  return { x: rightStart + position, y: row + stagger[6 - position], width: 1, height: 1, angle: 0 };
}

function mirrorX(key) {
  const totalWidth = rightStart + 7;
  return { ...key, x: totalWidth - key.x - key.width, angle: -key.angle };
}

const leftRedKey = { x: 5.55, y: 4.55, width: 1.9, height: 1, angle: 25, thumb: true };
const leftThumbs = [
  { x: 4.55, y: 5.75, width: 1, height: 1, angle: 25, thumb: true },
  { x: 5.5, y: 6.2, width: 1, height: 1, angle: 25, thumb: true },
  { x: 6.45, y: 6.65, width: 1, height: 1, angle: 25, thumb: true },
];

function rowKeys(row, leftCols, rightPositions) {
  return [...leftCols.map((col) => leftKey(row, col)), ...rightPositions.map((position) => rightKey(row, position))];
}

const allCols = [0, 1, 2, 3, 4, 5, 6];

export const keyPositions = [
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

export const boardSize = { width: rightStart + 7, height: 7.9 };

export const fingerOfKey = keyPositions.map((key) => {
  if (key.thumb) return "thumb";
  const center = key.x + key.width / 2;
  const fromEdge = center < boardSize.width / 2 ? center : boardSize.width - center;
  if (fromEdge < 2) return "pinky";
  if (fromEdge < 3) return "ring";
  if (fromEdge < 4) return "middle";
  return "index";
});
