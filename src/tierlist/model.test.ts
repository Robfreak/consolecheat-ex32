import assert from "node:assert/strict";
import test from "node:test";
import {
  ROWS_MAX,
  addItem,
  addRow,
  cancel,
  carryStep,
  contrast,
  drop,
  locate,
  moveRow,
  moveTo,
  navigate,
  newList,
  pickUp,
  recolorRow,
  removeItem,
  removeRow,
  renameRow,
  stepTarget,
  textOn,
  updateItem,
  type TierList,
} from "./model.ts";

/** S: a b | A: c | B..F empty | pool: d e */
function sample(): TierList {
  let l = newList("Test", "L");
  for (const id of ["a", "b", "c", "d", "e"]) l = addItem(l, id.toUpperCase(), null, id);
  l = moveTo(l, "a", { c: 0, i: 0 });
  l = moveTo(l, "b", { c: 0, i: 1 });
  l = moveTo(l, "c", { c: 1, i: 0 });
  return l;
}

test("default list: rows S A B C D F, empty pool", () => {
  const l = newList("X");
  assert.deepEqual(l.rows.map((r) => r.label), ["S", "A", "B", "C", "D", "F"]);
  assert.deepEqual(l.pool, []);
  const s = sample();
  assert.deepEqual(s.rows[0].items, ["a", "b"]);
  assert.deepEqual(s.pool, ["d", "e"]);
  assert.deepEqual(locate(s, "e"), { c: 6, i: 1 });
});

test("moveTo uses the final index, clamps it and is a no-op for the same place", () => {
  const s = sample();
  assert.deepEqual(moveTo(s, "a", { c: 0, i: 1 }).rows[0].items, ["b", "a"]);
  assert.deepEqual(moveTo(s, "a", { c: 3, i: 99 }).rows[3].items, ["a"]);
  assert.equal(moveTo(s, "a", { c: 0, i: 0 }), s);
  assert.equal(moveTo(s, "zzz", { c: 0, i: 0 }), s);
  assert.equal(moveTo(s, "a", { c: 99, i: 0 }), s);
  const toPool = moveTo(s, "b", { c: 6, i: 0 });
  assert.deepEqual(toPool.pool, ["b", "d", "e"]);
});

test("carried steps: arrows move between rows and positions; edges do nothing", () => {
  const s = sample();
  assert.equal(stepTarget(s, "a", "up"), null, "top row: up is an edge");
  assert.equal(stepTarget(s, "a", "left"), null, "first position: left is an edge");
  assert.equal(stepTarget(s, "b", "right"), null, "last position: right is an edge");
  assert.equal(stepTarget(s, "e", "down"), null, "pool: down is an edge");
  assert.deepEqual(stepTarget(s, "b", "down"), { c: 1, i: 1 }, "index kept, clamped to the target length");
  assert.deepEqual(stepTarget(s, "b", "left"), { c: 0, i: 0 });
  assert.deepEqual(stepTarget(s, "c", "down"), { c: 2, i: 0 }, "empty rows are valid targets while carrying");
  // Full keyboard sequence: pick up b, down, down, right (edge), drop.
  let l = s;
  const k = pickUp(l, "b");
  assert.ok(k);
  l = carryStep(l, k, "down").list;
  assert.deepEqual(locate(l, "b"), { c: 1, i: 1 });
  l = carryStep(l, k, "down").list;
  assert.deepEqual(locate(l, "b"), { c: 2, i: 0 });
  const edge = carryStep(l, k, "right");
  assert.equal(edge.moved, false);
  assert.equal(edge.list, l);
  const d = drop(l, k);
  assert.equal(d.changed, true);
  assert.deepEqual(l.rows[0].items, ["a"]);
  assert.deepEqual(l.rows[2].items, ["b"]);
  // Moving back to the origin and dropping is not a change (no undo entry).
  let m = s;
  const k2 = pickUp(m, "a");
  assert.ok(k2);
  m = carryStep(m, k2, "right").list;
  m = carryStep(m, k2, "left").list;
  assert.equal(drop(m, k2).changed, false);
});

test("cancel restores exactly the state before the pick-up", () => {
  const s = sample();
  const k = pickUp(s, "d");
  assert.ok(k);
  let l = carryStep(s, k, "up").list;
  l = carryStep(l, k, "up").list;
  l = carryStep(l, k, "up").list;
  assert.notDeepEqual(l, s);
  assert.equal(cancel(k), s);
  assert.equal(pickUp(s, "nope"), null);
});

test("focus navigation skips empty rows and stops at the edges", () => {
  const s = sample();
  assert.equal(navigate(s, null, "down"), "a", "nothing selected: first item");
  assert.equal(navigate(s, "a", "right"), "b");
  assert.equal(navigate(s, "b", "right"), null);
  assert.equal(navigate(s, "b", "down"), "c", "index clamped");
  assert.equal(navigate(s, "c", "down"), "d", "rows B..F are empty and skipped");
  assert.equal(navigate(s, "e", "up"), "c");
  assert.equal(navigate(s, "a", "up"), null);
  assert.equal(navigate(s, "e", "down"), null);
  assert.equal(navigate(newList("empty"), null, "down"), null);
});

test("rows: 1 to 10, rename, recolour, reorder; deleted row items go to the pool", () => {
  let l = sample();
  for (let i = 0; i < 10; i += 1) l = addRow(l, "N" + i);
  assert.equal(l.rows.length, ROWS_MAX);
  assert.equal(addRow(l, "x"), l, "no 11th row");
  l = sample();
  const removed = removeRow(l, l.rows[0].id);
  assert.equal(removed.rows.length, 5);
  assert.deepEqual(removed.pool, ["d", "e", "a", "b"], "items appended to Unsortiert");
  assert.equal(Object.keys(removed.items).length, 5, "no item lost");
  let one = l;
  while (one.rows.length > 1) one = removeRow(one, one.rows[0].id);
  assert.equal(removeRow(one, one.rows[0].id), one, "the last row stays");
  assert.equal(Object.keys(one.items).length, 5);
  assert.equal(one.pool.length + one.rows[0].items.length, 5);
  const moved = moveRow(l, 0, 2);
  assert.deepEqual(moved.rows.map((r) => r.label), ["A", "B", "S", "C", "D", "F"]);
  assert.deepEqual(moved.rows[2].items, ["a", "b"], "items move with their row");
  assert.equal(moveRow(l, 0, 9), l);
  const renamed = renameRow(l, l.rows[0].id, "  Gott  Tier ");
  assert.equal(renamed.rows[0].label, "Gott Tier");
  assert.equal(recolorRow(l, l.rows[0].id, "#12ABef").rows[0].color, "#12abef");
  assert.equal(recolorRow(l, l.rows[0].id, "red"), l, "invalid colour ignored");
});

test("row label colour always has at least 4.5:1 contrast", () => {
  for (let r = 0; r < 256; r += 17) for (let g = 0; g < 256; g += 17) for (let b = 0; b < 256; b += 17) {
    const hex = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
    assert.ok(contrast(hex, textOn(hex)) >= 4.5, hex);
  }
  assert.equal(textOn("#ffff7f"), "#000000");
  assert.equal(textOn("#1a237e"), "#ffffff");
  assert.equal(Math.round(contrast("#000000", "#ffffff")), 21);
});

test("items: text cards, images, rename, delete", () => {
  let l = newList("x");
  assert.equal(addItem(l, "   "), l, "no empty item");
  l = addItem(l, "", "data:image/webp;base64,AAAA", "img");
  assert.equal(l.items.img.label, "");
  assert.equal(updateItem(l, "img", { image: null }), l, "an image-only item keeps its image");
  l = addItem(l, "Zelda", null, "z");
  l = updateItem(l, "z", { label: "  The  Legend " });
  assert.equal(l.items.z.label, "The Legend");
  l = moveTo(l, "z", { c: 1, i: 0 });
  l = removeItem(l, "z");
  assert.equal(l.items.z, undefined);
  assert.deepEqual(l.rows[1].items, []);
});
