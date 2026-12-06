import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMoves, groupMoves, keysInRect, mergedSelection, toggledSelection } from "../js/selection.js";
import { keyCenter, layouts } from "../js/geometry.js";

const centers = layouts.split.keys.map(keyCenter);
const keys = Array.from({ length: 72 }, (_, index) => `K${index}`);

function isPermutation(next) {
  return [...next].sort().join() === [...keys].sort().join();
}

test("toggling and merging keep a sorted, unique selection", () => {
  assert.deepEqual(toggledSelection([3, 9], 5), [3, 5, 9]);
  assert.deepEqual(toggledSelection([3, 5, 9], 5), [3, 9]);
  assert.deepEqual(mergedSelection([9, 3], [3, 4]), [3, 4, 9]);
});

test("rectangle selects the boxes it touches", () => {
  const boxes = [{ left: 0, top: 0, right: 10, bottom: 10 }, { left: 20, top: 0, right: 30, bottom: 10 }, { left: 0, top: 20, right: 10, bottom: 30 }];
  assert.deepEqual(keysInRect(boxes, { left: 5, top: 5, right: 25, bottom: 8 }), [0, 1]);
  assert.deepEqual(keysInRect(boxes, { left: 11, top: 11, right: 19, bottom: 19 }), []);
});

test("moving a pair one key to the right shifts the displaced key into the gap", () => {
  const result = groupMoves(centers, [15, 16], 15, 16);
  assert.equal(result.error, undefined);
  const next = applyMoves(keys, result.moves);
  assert.deepEqual([next[15], next[16], next[17]], ["K17", "K15", "K16"]);
  assert.ok(isPermutation(next));
  assert.deepEqual(result.targets, [16, 17]);
});

test("moving a column down one row is a permutation", () => {
  const result = groupMoves(centers, [1, 15], 1, 15);
  const next = applyMoves(keys, result.moves);
  assert.deepEqual([next[15], next[29], next[1]], ["K1", "K15", "K29"]);
  assert.ok(isPermutation(next));
});

test("moves that leave the board or collide are refused", () => {
  assert.match(groupMoves(centers, [0, 1], 1, 0).error, /outside/);
  assert.match(groupMoves(centers, [12, 13], 12, 13).error, /outside/);
});

test("a single key moved onto another swaps them", () => {
  const next = applyMoves(keys, groupMoves(centers, [20], 20, 30).moves);
  assert.deepEqual([next[20], next[30]], ["K30", "K20"]);
});
