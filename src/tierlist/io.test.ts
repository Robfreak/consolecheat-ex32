import assert from "node:assert/strict";
import test from "node:test";
import { exportJson, importJson } from "./io.ts";
import { addItem, moveTo, newList } from "./model.ts";

const IMG = "data:image/webp;base64,UklGRhYAAABXRUJQVlA4";

function file(lists: unknown, extra: Record<string, unknown> = {}) {
  return JSON.stringify({ format: "consolecheat-tierlist", version: 1, lists, ...extra });
}
const row = (label = "S", color = "#ff7f7f", items: unknown[] = []) => ({ label, color, items });

test("export -> import round-trip keeps titles, rows, order and images", () => {
  let l = newList("Beste RPGs");
  l = addItem(l, "Zelda", IMG, "z");
  l = addItem(l, "Mario", null, "m");
  l = addItem(l, "Pool", null, "p");
  l = moveTo(l, "z", { c: 0, i: 0 });
  l = moveTo(l, "m", { c: 0, i: 1 });
  const r = importJson(exportJson([l, newList("Zweite")]));
  assert.ok(r.ok);
  assert.equal(r.lists.length, 2);
  assert.equal(r.items, 3);
  assert.equal(r.images, 1);
  const back = r.lists[0];
  assert.equal(back.title, "Beste RPGs");
  assert.deepEqual(back.rows.map((x) => x.label), ["S", "A", "B", "C", "D", "F"]);
  assert.deepEqual(back.rows[0].items.map((id) => back.items[id].label), ["Zelda", "Mario"]);
  assert.equal(back.items[back.rows[0].items[0]].image, IMG);
  assert.deepEqual(back.pool.map((id) => back.items[id].label), ["Pool"]);
  assert.equal(JSON.parse(exportJson([l])).version, 1);
});

test("import validation: each problem has its own code, nothing throws", () => {
  const cases: [unknown, string][] = [
    ["{", "json"],
    [JSON.stringify([]), "format"],
    [JSON.stringify({ format: "x", version: 1, lists: [] }), "format"],
    [file([{ rows: [row()] }], { version: 2 }), "version"],
    [file([]), "lists"],
    [file(Array.from({ length: 11 }, () => ({ rows: [row()] }))), "lists"],
    [file([{ title: 5, rows: [row()] }]), "title"],
    [file([{ rows: [] }]), "rows"],
    [file([{ rows: Array.from({ length: 11 }, () => row()) }]), "rows"],
    [file([{ rows: [{ label: 1, color: "#000000" }] }]), "row"],
    [file([{ rows: [row("S", "red")] }]), "color"],
    [file([{ rows: [row("S", "#ff7f7f", [{ label: "" }])] }]), "item"],
    [file([{ rows: [row("S", "#ff7f7f", ["x"])] }]), "item"],
    [file([{ rows: [row("S", "#ff7f7f", [{ label: "a", image: "data:image/svg+xml;base64,PHN2Zz4=" }])] }]), "image"],
    [file([{ rows: [row("S", "#ff7f7f", [{ label: "a", image: "https://example.invalid/x.png" }])] }]), "image"],
    [file([{ rows: [row()], pool: Array.from({ length: 301 }, (_, i) => ({ label: "i" + i })) }]), "items"],
    [file([{ rows: [row()], pool: "x" }]), "items"],
  ];
  for (const [input, code] of cases) {
    const r = importJson(input);
    assert.equal(r.ok, false, String(input).slice(0, 80));
    if (!r.ok) assert.equal(r.error, code, String(input).slice(0, 120));
  }
  const where = importJson(file([{ rows: [row(), row("A", "#zzzzzz")] }]));
  assert.ok(!where.ok && where.where === "1 / 2");
  assert.deepEqual(importJson("x".repeat(10 * 1024 * 1024 + 1)), { ok: false, error: "size" });
  for (const g of [undefined, null, 42, "", "null", "[]", "{}", '{"format":"consolecheat-tierlist"}', "\u0000"]) {
    assert.doesNotThrow(() => importJson(g));
    assert.equal(importJson(g).ok, false);
  }
  // Labels are cleaned and cut, colours lower-cased, unknown fields dropped.
  const ok = importJson(file([{ title: "  T\n", evil: 1, rows: [row(" S ", "#FF7F7F", [{ label: "x".repeat(100), hack: true }])] }]));
  assert.ok(ok.ok);
  const l = ok.lists[0];
  assert.equal(l.title, "T");
  assert.equal(l.rows[0].color, "#ff7f7f");
  assert.equal(l.items[l.rows[0].items[0]].label.length, 60);
  assert.deepEqual(Object.keys(l.items[l.rows[0].items[0]]).sort(), ["id", "image", "label"]);
});
