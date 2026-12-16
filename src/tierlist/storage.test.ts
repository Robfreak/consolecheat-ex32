import assert from "node:assert/strict";
import test from "node:test";
import { addItem, moveTo, newList } from "./model.ts";
import { MERKLISTE_KEY, readMerkliste } from "./merkliste.ts";
import { LANG_KEY, STORE_KEY, THEME_KEY, defaultStore, isQuotaError, loadStore, parseStore, persist, resetStore, serializeStore, type Store } from "./storage.ts";

const IMG = "data:image/webp;base64," + "A".repeat(4000);

function memory(init: Record<string, string> = {}, limit = Infinity) {
  const data = new Map(Object.entries(init));
  let writes = 0;
  return {
    data,
    get writes() {
      return writes;
    },
    getItem: (k: string) => (data.has(k) ? (data.get(k) as string) : null),
    setItem: (k: string, v: string) => {
      if (v.length > limit) {
        const e = new Error("quota");
        e.name = "QuotaExceededError";
        throw e;
      }
      writes += 1;
      data.set(k, String(v));
    },
    removeItem: (k: string) => void data.delete(k),
  };
}

function withItem(s: Store, label: string, image: string | null, id: string): Store {
  return { ...s, lists: s.lists.map((l) => (l.id === s.active ? addItem(l, label, image, id) : l)) };
}

test("key consolecheat-tierlist-v1; state round-trips (order, images, active list, hidePool)", () => {
  assert.equal(STORE_KEY, "consolecheat-tierlist-v1");
  let l = newList("A");
  l = addItem(l, "Zelda", IMG, "z");
  l = moveTo(l, "z", { c: 2, i: 0 });
  const l2 = newList("B");
  const s: Store = { lists: [l, l2], active: l2.id, hidePool: true };
  const back = parseStore(serializeStore(s));
  assert.ok(back);
  assert.equal(back.lists.length, 2);
  assert.equal(back.active, back.lists[1].id);
  assert.equal(back.hidePool, true);
  const z = back.lists[0].rows[2].items[0];
  assert.equal(back.lists[0].items[z].image, IMG);
});

test("corrupt data falls back to the defaults with status corrupt and is not overwritten on load", () => {
  for (const raw of ["{", "null", "[]", JSON.stringify({ schema: "consolecheat-tierlist", version: 2, lists: [] }), JSON.stringify({ schema: "consolecheat-tierlist", version: 1, lists: [] }), JSON.stringify({ schema: "consolecheat-tierlist", version: 1, lists: [{ rows: [] }] })]) {
    const st = memory({ [STORE_KEY]: raw });
    const r = loadStore(st, "Meine Tier-List");
    assert.equal(r.status, "corrupt", raw);
    assert.equal(r.store.lists.length, 1);
    assert.equal(r.store.lists[0].title, "Meine Tier-List");
    assert.equal(st.data.get(STORE_KEY), raw, "loading never writes");
  }
  assert.equal(loadStore(memory()).status, "empty");
  assert.equal(loadStore(null).status, "blocked");
  assert.equal(loadStore({ getItem: () => { throw new Error("SecurityError"); } }).status, "blocked");
  // Tolerant per list and per image: a bad image becomes a text card, a bad list is skipped.
  const raw = JSON.stringify({ schema: "consolecheat-tierlist", version: 1, active: 5, lists: [{ rows: "x" }, { title: "ok", rows: [{ label: "S", color: "#ffffff", items: [{ label: "a", image: "data:image/svg+xml;base64,AAAA" }, { label: "", image: "bad" }] }] }] });
  const p = parseStore(raw);
  assert.ok(p);
  assert.equal(p.lists.length, 1);
  assert.equal(p.active, p.lists[0].id);
  const items = Object.values(p.lists[0].items);
  assert.deepEqual(items.map((i) => [i.label, i.image]), [["a", null]]);
});

test("saves only after a real change", () => {
  const st = memory();
  const s = defaultStore();
  const first = persist(st, s, null);
  assert.equal(first.status, "ok");
  assert.equal(st.writes, 1);
  const again = persist(st, { ...s }, first.raw);
  assert.equal(again.status, "unchanged");
  assert.equal(st.writes, 1, "same content: no write");
  const changed = persist(st, withItem(s, "Zelda", null, "z"), first.raw);
  assert.equal(changed.status, "ok");
  assert.equal(st.writes, 2);
});

test("quota error: the image is dropped with a notice, or the change stays unsaved; never silent loss", () => {
  const base = defaultStore();
  const raw0 = serializeStore(base);
  const st = memory({}, raw0.length + 500);
  const r0 = persist(st, base, null);
  assert.equal(r0.status, "ok");
  const withImg = withItem(base, "Zelda", IMG, "z");
  const withoutImg = withItem(base, "Zelda", null, "z");
  const r = persist(st, withImg, r0.raw, withoutImg);
  assert.equal(r.status, "imageDropped");
  assert.equal(r.store, withoutImg);
  const saved = parseStore(st.data.get(STORE_KEY) as string);
  assert.ok(saved);
  const it = Object.values(saved.lists[0].items);
  assert.deepEqual(it.map((i) => [i.label, i.image]), [["Zelda", null]], "item kept as text card");
  // Even the fallback does not fit: the change stays in memory, the stored value is untouched.
  const tiny = memory({ [STORE_KEY]: raw0 }, 10);
  const u = persist(tiny, withImg, raw0, withoutImg);
  assert.equal(u.status, "unsaved");
  assert.equal(u.store, withImg, "on screen nothing is lost");
  assert.equal(u.raw, raw0, "last saved state is still the reference");
  assert.equal(tiny.data.get(STORE_KEY), raw0);
  // Other errors are "blocked".
  assert.equal(persist({ setItem: () => { throw new Error("SecurityError"); } }, withImg, null).status, "blocked");
  assert.equal(persist(null, withImg, null).status, "blocked");
  assert.ok(isQuotaError({ name: "NS_ERROR_DOM_QUOTA_REACHED" }));
  assert.ok(isQuotaError({ code: 22 }));
  assert.ok(!isQuotaError(new Error("x")));
});

test("the reset removes only consolecheat-tierlist-v1", () => {
  const st = memory({ [STORE_KEY]: "x", [LANG_KEY]: "en", [THEME_KEY]: "light", [MERKLISTE_KEY]: "m", "consolecheat-splits-v1": "s" });
  assert.ok(resetStore(st));
  assert.deepEqual([...st.data.keys()].sort(), [LANG_KEY, THEME_KEY, MERKLISTE_KEY, "consolecheat-splits-v1"].sort());
  assert.equal(resetStore({ removeItem: () => { throw new Error("x"); } }), false);
});

test("Merkliste is read only (getItem only) and any problem gives an empty list", () => {
  const calls: string[] = [];
  const ro = (raw: string | null) => ({
    getItem: (k: string) => {
      calls.push("get:" + k);
      return raw;
    },
    setItem: () => calls.push("set"),
    removeItem: () => calls.push("remove"),
  });
  const good = JSON.stringify({ schema: "consolecheat-ex6-merkliste", version: 1, lists: { backlog: [{ name: "Zelda", titleIds: [] }, { name: " zelda " }], playing: [{ name: "Astro Bot" }, { nope: 1 }, "x"], wishlist: "bad" } });
  assert.deepEqual(readMerkliste(ro(good)), ["Zelda", "Astro Bot"]);
  assert.deepEqual(calls, ["get:" + MERKLISTE_KEY]);
  for (const raw of [null, "{", "[]", JSON.stringify({ schema: "x", version: 1, lists: {} }), JSON.stringify({ schema: "consolecheat-ex6-merkliste", version: 2, lists: {} })]) assert.deepEqual(readMerkliste(ro(raw)), []);
  assert.deepEqual(readMerkliste({ getItem: () => { throw new Error("blocked"); } }), []);
  assert.deepEqual(readMerkliste(null), []);
  assert.ok(!calls.includes("set") && !calls.includes("remove"));
});
