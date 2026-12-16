import assert from "node:assert/strict";
import test from "node:test";
import { addItem, moveTo, newList } from "./model.ts";
import { CARD, EXPORT_WIDTH, GAP, LABEL_PAD, LABEL_SIZE, LABEL_SIZE_MIN, LABEL_W, PAD, SCALE, TITLE_H, ellipsize, fileName, fitLabel, layout, perLine, wrap } from "./png.ts";

// Character widths of Outfit 600 at 30 px, measured in Chrome (canvas measureText).
const OUTFIT_600: Record<string, number> = {"0":19.8,"1":11.01,"2":16.59,"3":16.5,"4":18.12,"5":16.59,"6":17.04,"7":15.75,"8":16.65,"9":17.04,"A":21.45,"B":18.93,"C":20.58,"D":22.41,"E":18.06,"F":17.34,"G":23.34,"H":21.63,"I":8.4,"J":15.39,"K":20.64,"L":16.68,"M":25.5,"N":21.81,"O":24,"P":18.48,"Q":24.6,"R":19.2,"S":17.07,"T":18.87,"U":20.88,"V":21.15,"W":29.76,"X":21.21,"Y":20.37,"Z":17.94,"a":17.64,"b":17.64,"c":14.76,"d":17.64,"e":16.23,"f":12.57,"g":17.37,"h":16.86,"i":7.44,"j":7.71,"k":15.84,"l":7.41,"m":26.01,"n":16.86,"o":17.07,"p":17.64,"q":17.64,"r":13.02,"s":13.32,"t":11.67,"u":15.84,"v":15.69,"w":23.07,"x":15.69,"y":15.78,"z":13.98," ":5.85,"-":13.86,"_":14.79,"!":8.22,"?":15.09,"ä":17.64,"ö":17.07,"ü":15.84,"Ä":21.45,"Ö":24,"Ü":20.88,"ß":17.55,".":8.85,"&":20.4,"/":11.79,":":8.43,"(":9.12,")":9.12};
const outfit = (s: string) => [...s].reduce((sum, ch) => sum + (OUTFIT_600[ch] ?? 20), 0);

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

test("PNG labels: pool and typical row labels show in full", () => {
  const avail = LABEL_W - LABEL_PAD;
  const fits = (f: { lines: string[]; size: number }) => f.lines.every((l) => (outfit(l) * f.size) / LABEL_SIZE <= avail + 1e-9);
  // The old behaviour: "Unsortiert" at 30 px is wider than the label column.
  assert.ok(outfit("Unsortiert") > avail);
  assert.equal(ellipsize("Unsortiert", avail, outfit).endsWith("…"), true, "old code shortened it");
  for (const name of ["Unsortiert", "Unsorted", "S", "A", "Top 10", "Must Play", "Lieblings", "God Tier", "Mittelmaß"]) {
    const f = fitLabel(name, avail, outfit);
    assert.deepEqual(f.lines.length === 1 ? f.lines : [f.lines.join(" ")], [name], name + " in full");
    assert.ok(!f.lines.join("").includes("…"), name);
    assert.ok(f.size >= LABEL_SIZE_MIN && f.size <= LABEL_SIZE);
    assert.ok(fits(f), name + " fits");
  }
  assert.equal(fitLabel("S", avail, outfit).size, LABEL_SIZE, "short labels keep the full size");
  assert.ok(fitLabel("Unsortiert", avail, outfit).size < LABEL_SIZE, "pool label shrinks instead of being cut");
  // 10 wide characters: shrink to the minimum, then wrap into two lines, still without "…".
  for (const wide of ["WWWWWWWWWW", "MMMMMMMMMM"]) {
    const f = fitLabel(wide, avail, outfit);
    assert.equal(f.size, LABEL_SIZE_MIN);
    assert.equal(f.lines.join(""), wide, wide + " in full");
    assert.ok(fits(f));
  }
  const two = fitLabel("Beste Spiele aller Zeiten", avail, outfit);
  assert.ok(fits(two));
  // Truly long names may still get "…", but never overflow.
  const long = fitLabel("WWWWWWWWWWWWWWWWWWWWWWWW", avail, outfit);
  assert.equal(long.lines.length, 2);
  assert.ok(long.lines[1].endsWith("…"));
  assert.ok(fits(long));
  assert.deepEqual(fitLabel("", avail, outfit).lines, ["?"]);
});

test("PNG layout carries fitted label lines for the pool and rows", () => {
  let l = newList("T");
  l = addItem(l, "Game", null, "g0");
  const avail = LABEL_W - LABEL_PAD;
  for (const poolLabel of ["Unsortiert", "Unsorted"]) {
    const a = layout(l, { hidePool: false, poolLabel, titleFallback: "x", measure: outfit, labelFont: outfit });
    const pool = a.rows[a.rows.length - 1];
    assert.equal(pool.labelLines.join(" "), poolLabel);
    assert.ok((outfit(poolLabel) * pool.labelSize) / LABEL_SIZE <= avail);
    assert.equal(a.rows[0].labelLines.join(""), "S");
    assert.equal(a.rows[0].labelSize, LABEL_SIZE);
    assert.equal(perLine(), 10, "label column width unchanged");
  }
});
