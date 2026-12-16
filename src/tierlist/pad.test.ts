import assert from "node:assert/strict";
import test from "node:test";
import { addItem, carryStep, drop, locate, moveTo, navigate, newList, pickUp, type TierList } from "./model.ts";
import { keyIntent, pollPads, type Intent, type PadLike, type PadsMemory } from "./pad.ts";

const pad = (id: string, pressed: number[] = [], axes: number[] = [0, 0], index = 0): PadLike => ({ index, id, connected: true, axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })) });

test("first poll per pad, after a reconnect and on a pad change is inert", () => {
  let mem: PadsMemory = {};
  let r = pollPads([pad("A", [0, 12])], mem);
  assert.deepEqual(r.intents, [], "held on load");
  mem = r.memory;
  r = pollPads([pad("A", [0, 12])], mem);
  assert.deepEqual(r.intents, [], "still held: no repeat");
  mem = pollPads([pad("A")], r.memory).memory;
  r = pollPads([pad("A", [0])], mem);
  assert.deepEqual(r.intents, ["grab"]);
  mem = pollPads([null], r.memory).memory;
  r = pollPads([pad("A", [1])], mem);
  assert.deepEqual(r.intents, [], "first poll after reconnect");
  r = pollPads([pad("B", [1, 13])], r.memory);
  assert.deepEqual(r.intents, [], "different pad in the slot");
  r = pollPads([pad("B", [1, 13, 15])], r.memory);
  assert.deepEqual(r.intents, ["right"]);
  assert.deepEqual(pollPads(null, {}).intents, []);
});

test("buttons map to intents: × grab, ○ cancel, D-pad; other buttons ignored", () => {
  let mem = pollPads([pad("A")], {}).memory;
  const r = pollPads([pad("A", [0, 1, 2, 3, 12, 13, 14, 15])], mem);
  assert.deepEqual(r.intents, ["grab", "cancel", "up", "down", "left", "right"]);
  mem = r.memory;
});

test("left stick works like the D-pad with hysteresis", () => {
  let mem = pollPads([pad("A")], {}).memory;
  let r = pollPads([pad("A", [], [0, -0.5])], mem);
  assert.deepEqual(r.intents, [], "below 0.6: nothing");
  r = pollPads([pad("A", [], [0, -0.9])], r.memory);
  assert.deepEqual(r.intents, ["up"]);
  r = pollPads([pad("A", [], [0, -0.4])], r.memory);
  assert.deepEqual(r.intents, [], "still held above 0.3");
  r = pollPads([pad("A", [], [0, -0.1])], r.memory);
  r = pollPads([pad("A", [], [0.95, 0])], r.memory);
  assert.deepEqual(r.intents, ["right"]);
  r = pollPads([pad("A", [], [Number.NaN, 0])], r.memory);
  assert.deepEqual(r.intents, []);
  mem = r.memory;
});

test("keyboard keys: arrows, Space/Enter grab, Esc cancel only while carrying", () => {
  assert.equal(keyIntent({ key: "ArrowUp" }, false), "up");
  assert.equal(keyIntent({ key: "ArrowRight", repeat: true }, true), "right", "arrows may repeat");
  assert.equal(keyIntent({ key: " " }, false), "grab");
  assert.equal(keyIntent({ key: "Enter" }, true), "grab");
  assert.equal(keyIntent({ key: " ", repeat: true }, true), null, "held Space does not drop and re-pick");
  assert.equal(keyIntent({ key: "Escape" }, true), "cancel");
  assert.equal(keyIntent({ key: "Escape" }, false), null);
  assert.equal(keyIntent({ key: "ArrowUp", ctrlKey: true }, false), null);
  assert.equal(keyIntent({ key: "a" }, false), null);
});

test("pad and keyboard drive the same model: select, pick up, move, drop", () => {
  let l: TierList = newList("x");
  for (const id of ["a", "b", "c"]) l = addItem(l, id, null, id);
  l = moveTo(l, "a", { c: 0, i: 0 });
  // Intent stream as a pad would produce it.
  const seq: Intent[] = ["down", "down", "grab", "up", "up", "up", "up", "up", "right", "grab"];
  let sel: string | null = null;
  let carry: ReturnType<typeof pickUp> = null;
  for (const it of seq) {
    if (carry) {
      if (it === "grab") {
        assert.equal(drop(l, carry).changed, true);
        carry = null;
      } else if (it !== "cancel") l = carryStep(l, carry, it).list;
      continue;
    }
    if (it === "grab" && sel) carry = pickUp(l, sel);
    else if (it !== "grab" && it !== "cancel") sel = navigate(l, sel, it) ?? sel;
  }
  assert.equal(sel, "b");
  assert.deepEqual(locate(l, "b"), { c: 1, i: 0 }, "5x up from the pool reaches row A (index clamped), right is an edge");
});
