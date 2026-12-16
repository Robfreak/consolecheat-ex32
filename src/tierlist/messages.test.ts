import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { copy, fill, formatKb, initialLang, isLang } from "./messages.ts";

function shape(value: unknown, path = ""): string[] {
  if (typeof value === "string") return [path + ":" + [...value.matchAll(/\{([A-Za-z0-9]+)\}/g)].map((m) => m[1]).sort().join(",")];
  if (value && typeof value === "object") return Object.keys(value).sort().flatMap((key) => shape((value as Record<string, unknown>)[key], path + "." + key));
  return [path + ":?"];
}

test("German and English have the same keys and placeholders", () => {
  assert.deepEqual(shape(copy.de), shape(copy.en));
  for (const lang of ["de", "en"] as const) for (const line of shape(copy[lang])) assert.ok(!line.endsWith(":?"), line);
});

test("German is the default language", () => {
  assert.equal(initialLang(null), "de");
  assert.equal(initialLang("fr"), "de");
  assert.equal(initialLang("en"), "en");
  assert.ok(isLang("de"));
  assert.equal(fill("{a} und {b}", { a: 1 }), "1 und {b}");
  assert.equal(formatKb(2048, "de"), "2 KB");
  assert.equal(formatKb(5 * 1024 * 1024, "en"), "5 MB");
});

test("required texts: quota notice, position announcement, issues, key", () => {
  assert.match(copy.de.imageQuota, /^Speicher voll, Bild nicht gespeichert/);
  assert.match(copy.en.imageQuota, /^Storage full, image not saved/);
  assert.equal(fill(copy.de.pos, { label: "Zelda", row: "A", i: 2, n: 5 }), "Zelda in A, Position 2 von 5.");
  assert.equal(fill(copy.en.pos, { label: "Zelda", row: "A", i: 2, n: 5 }), "Zelda in A, position 2 of 5.");
  assert.equal(copy.de.pool, "Unsortiert");
  for (const lang of ["de", "en"] as const) {
    const issues = Object.values(copy[lang].issues);
    assert.equal(new Set(issues).size, issues.length, "every import error has its own message");
    assert.equal(issues.length, 13);
    assert.match(copy[lang].storageNote, /consolecheat-tierlist-v1/);
    assert.match(copy[lang].deleteAsk, /consolecheat-tierlist-v1/);
    assert.equal(copy[lang].toolsHeading, lang === "de" ? "Weitere Werkzeuge" : "Other tools");
  }
});

test("the UI wires aria-live, pointer events (no HTML5 item DnD), pad polling and the canvas export as specified", () => {
  const ui = readFileSync(new URL("./TierList.tsx", import.meta.url), "utf8");
  const draw = readFileSync(new URL("./draw.ts", import.meta.url), "utf8");
  assert.match(ui, /aria-live="polite"/);
  assert.match(ui, /role="alert"/);
  assert.match(ui, /onPointerDown=/);
  assert.match(ui, /setPointerCapture/);
  assert.match(ui, /window\.scrollBy\(0, dy\)/, "auto-scroll at the edges");
  assert.doesNotMatch(ui, /draggable=\{true\}|draggable="true"|onDragStart/, "items do not use HTML5 drag and drop");
  assert.match(ui, /pollPads\(readPads\(\), memory\)/);
  assert.match(ui, /keyIntent\(e, !!carryRef\.current\)/);
  assert.match(draw, /document\.fonts\.ready/);
  assert.match(draw, /createImageBitmap/);
  assert.doesNotMatch(draw, /html2canvas|crossOrigin|src = "http/);
  const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
  assert.match(css, /touch-action: none/);
  assert.match(css, /prefers-reduced-motion/);
});
