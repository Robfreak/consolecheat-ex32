import assert from "node:assert/strict";
import test from "node:test";
import { addItem, moveTo, newList } from "./model.ts";
import { CARD, EXPORT_WIDTH, GAP, PAD, SCALE, TITLE_H, ellipsize, fileName, layout, perLine, wrap } from "./png.ts";

const measure = (t: string) => t.length * 7;

test("ellipsize and wrap shorten long names with …", () => {
  assert.equal(ellipsize("Zelda", 100, measure), "Zelda");
  const e = ellipsize("The Legend of Zelda: Tears of the Kingdom", 88, measure);
  assert.ok(e.endsWith("…"));
  assert.ok(measure(e) <= 88, e);
  assert.equal(ellipsize("abc", 1, measure), "…");
  const lines = wrap("The Legend of Zelda Tears of the Kingdom Deluxe Edition", 86, 4, measure);
  assert.ok(lines.length <= 4);
  for (const l of lines) assert.ok(measure(l) <= 86, l);
  assert.ok(lines[lines.length - 1].endsWith("…"));
  assert.deepEqual(wrap("Mario", 86, 4, measure), ["Mario"]);
  assert.equal(fileName("Beste RPGs!"), "tierlist-beste-rpgs");
});

test("layout: size, rows wrap, pool can be hidden", () => {
  let l = newList("T");
  for (let i = 0; i < 25; i += 1) l = addItem(l, "Game " + i, null, "g" + i);
  for (let i = 0; i < 12; i += 1) l = moveTo(l, "g" + i, { c: 0, i });
  const n = perLine();
  assert.equal(n, 10);
  const a = layout(l, { hidePool: false, poolLabel: "Unsortiert", titleFallback: "x", measure });
  assert.equal(a.width, EXPORT_WIDTH);
  assert.equal(a.rows.length, 7);
  assert.equal(a.rows[0].h, 2 * (CARD + GAP) + GAP, "12 items = 2 lines");
  assert.equal(a.rows[6].label, "Unsortiert");
  assert.equal(a.rows[6].cards.length, 13);
  const expected = PAD + TITLE_H + a.rows.reduce((s, r) => s + r.h + GAP, 0) - GAP + PAD;
  assert.equal(a.height, expected);
  for (const r of a.rows) for (const c of r.cards) assert.ok(c.x + c.size <= EXPORT_WIDTH - PAD, "cards stay inside");
  const b = layout(l, { hidePool: true, poolLabel: "Unsortiert", titleFallback: "x", measure });
  assert.equal(b.rows.length, 6);
  assert.ok(b.height < a.height);
  assert.equal(SCALE, 2, "rendered at 2x");
  assert.equal(a.rows[0].text, "#000000");
});
