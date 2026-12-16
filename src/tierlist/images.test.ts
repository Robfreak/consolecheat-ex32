import assert from "node:assert/strict";
import test from "node:test";
import { ACCEPT_ATTR, DATA_URL_RE, checkFile, fitSize, labelFromFile, sniff } from "./images.ts";

const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const JPG = bytes(0xff, 0xd8, 0xff, 0xe0);
const GIF = bytes(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);
const WEBP = bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

test("only PNG, JPEG, GIF and WebP pass, by content; SVG is rejected", () => {
  assert.equal(sniff(PNG), "image/png");
  assert.equal(sniff(JPG), "image/jpeg");
  assert.equal(sniff(GIF), "image/gif");
  assert.equal(sniff(WEBP), "image/webp");
  assert.equal(sniff(SVG), null);
  assert.deepEqual(checkFile("image/svg+xml", 100, SVG), { ok: false, error: "type" });
  assert.deepEqual(checkFile("", 100, SVG), { ok: false, error: "type" }, "no type and SVG content");
  assert.deepEqual(checkFile("image/png", 100, SVG), { ok: false, error: "type" }, "renamed SVG");
  assert.deepEqual(checkFile("image/bmp", 100, PNG), { ok: false, error: "type" });
  assert.deepEqual(checkFile("image/png", 100, PNG), { ok: true, type: "image/png" });
  assert.deepEqual(checkFile("", 100, WEBP), { ok: true, type: "image/webp" });
  assert.deepEqual(checkFile("image/png", 16 * 1024 * 1024, PNG), { ok: false, error: "size" });
  assert.doesNotMatch(ACCEPT_ATTR, /svg/);
  assert.ok(DATA_URL_RE.test("data:image/webp;base64,AAAA"));
  assert.ok(!DATA_URL_RE.test("data:image/svg+xml;base64,AAAA"));
  assert.ok(!DATA_URL_RE.test("data:image/png;base64,AA AA"));
});

test("downscale to about 128 px, keep aspect, never upscale", () => {
  assert.deepEqual(fitSize(1024, 512), { w: 128, h: 64 });
  assert.deepEqual(fitSize(300, 1200), { w: 32, h: 128 });
  assert.deepEqual(fitSize(64, 32), { w: 64, h: 32 });
  assert.deepEqual(fitSize(5000, 1), { w: 128, h: 1 });
  assert.deepEqual(fitSize(0, 10), { w: 1, h: 1 });
  assert.equal(labelFromFile("final_fantasy-vii.png"), "final fantasy vii");
});
