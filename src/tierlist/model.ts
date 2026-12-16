// Tier list model: lists, rows, an unsorted pool and items. Pure functions only.
//
// Containers of a list are addressed by index c: 0..rows.length-1 are the rows,
// c === rows.length is the pool ("Unsortiert"). Positions are { c, i }.

export type Item = { id: string; label: string; image: string | null };
export type Row = { id: string; label: string; color: string; items: string[] };
export type TierList = { id: string; title: string; rows: Row[]; pool: string[]; items: Record<string, Item> };
export type Pos = { c: number; i: number };
export type Dir = "up" | "down" | "left" | "right";

export const ROWS_MIN = 1;
export const ROWS_MAX = 10;
export const LISTS_MAX = 10;
export const ITEMS_MAX = 300;
export const LABEL_MAX = 60;
export const ROW_LABEL_MAX = 24;
export const TITLE_MAX = 80;
export const COLOR_RE = /^#[0-9a-f]{6}$/;

export const DEFAULT_ROWS: readonly { label: string; color: string }[] = [
  { label: "S", color: "#ff7f7f" },
  { label: "A", color: "#ffbf7f" },
  { label: "B", color: "#ffdf80" },
  { label: "C", color: "#ffff7f" },
  { label: "D", color: "#bfff7f" },
  { label: "F", color: "#7fbfff" },
];
export const NEW_ROW_COLORS = ["#c39bd3", "#76d7c4", "#f1948a", "#85c1e9", "#f8c471", "#aab7b8"];

let counter = 0;
export function uid(prefix = "x"): string {
  counter += 1;
  return prefix + Date.now().toString(36) + counter.toString(36) + Math.floor(Math.random() * 46656).toString(36);
}

export function cleanText(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return [...v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim()].slice(0, max).join("");
}

export function newList(title: string, id = uid("l")): TierList {
  return {
    id,
    title: cleanText(title, TITLE_MAX),
    rows: DEFAULT_ROWS.map((r, i) => ({ id: id + "r" + i, label: r.label, color: r.color, items: [] })),
    pool: [],
    items: {},
  };
}

// ---- contrast ----------------------------------------------------------------

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of #rrggbb. */
export function luminance(hex: string): number {
  const m = COLOR_RE.exec(hex.toLowerCase());
  if (!m) return 0;
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Text colour for a row label: black or white, whichever contrasts more (always >= 4.5:1). */
export function textOn(bg: string): "#000000" | "#ffffff" {
  return contrast(bg, "#000000") >= contrast(bg, "#ffffff") ? "#000000" : "#ffffff";
}

export function normalizeColor(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const c = v.trim().toLowerCase();
  return COLOR_RE.test(c) ? c : null;
}

// ---- containers and moves ----------------------------------------------------

export function containers(list: TierList): string[][] {
  return [...list.rows.map((r) => r.items), list.pool];
}

export function locate(list: TierList, id: string): Pos | null {
  const all = containers(list);
  for (let c = 0; c < all.length; c += 1) {
    const i = all[c].indexOf(id);
    if (i >= 0) return { c, i };
  }
  return null;
}

function withContainers(list: TierList, all: string[][]): TierList {
  return { ...list, rows: list.rows.map((r, c) => ({ ...r, items: all[c] })), pool: all[list.rows.length] };
}

/** Moves an item to container c at final index i (clamped). Returns the same list if nothing changes. */
export function moveTo(list: TierList, id: string, to: Pos): TierList {
  const from = locate(list, id);
  if (!from) return list;
  const all = containers(list).map((x) => x.slice());
  if (to.c < 0 || to.c >= all.length) return list;
  all[from.c].splice(from.i, 1);
  const i = Math.max(0, Math.min(to.i, all[to.c].length));
  if (from.c === to.c && from.i === i) return list;
  all[to.c].splice(i, 0, id);
  return withContainers(list, all);
}

/**
 * Target of one carried step. left/right move within the container, up/down move to the
 * previous/next container keeping the index (clamped). Edges return null (no wrap):
 * up from the top row, down from the pool, left at index 0, right at the end.
 */
export function stepTarget(list: TierList, id: string, dir: Dir): Pos | null {
  const p = locate(list, id);
  if (!p) return null;
  const all = containers(list);
  if (dir === "left") return p.i > 0 ? { c: p.c, i: p.i - 1 } : null;
  if (dir === "right") return p.i < all[p.c].length - 1 ? { c: p.c, i: p.i + 1 } : null;
  const c = dir === "up" ? p.c - 1 : p.c + 1;
  if (c < 0 || c >= all.length) return null;
  return { c, i: Math.min(p.i, all[c].length) };
}

/** Focus navigation (nothing carried): next item in that direction, skipping empty containers. */
export function navigate(list: TierList, id: string | null, dir: Dir): string | null {
  const all = containers(list);
  const p = id ? locate(list, id) : null;
  if (!p) return all.find((x) => x.length)?.[0] ?? null;
  if (dir === "left") return all[p.c][p.i - 1] ?? null;
  if (dir === "right") return all[p.c][p.i + 1] ?? null;
  const step = dir === "up" ? -1 : 1;
  for (let c = p.c + step; c >= 0 && c < all.length; c += step) {
    if (all[c].length) return all[c][Math.min(p.i, all[c].length - 1)];
  }
  return null;
}

// ---- carry (keyboard and gamepad share this) ---------------------------------

export type Carry = { id: string; origin: Pos; before: TierList };

export function pickUp(list: TierList, id: string): Carry | null {
  const origin = locate(list, id);
  return origin ? { id, origin, before: list } : null;
}

export function carryStep(list: TierList, carry: Carry, dir: Dir): { list: TierList; moved: boolean } {
  const to = stepTarget(list, carry.id, dir);
  if (!to) return { list, moved: false };
  const next = moveTo(list, carry.id, to);
  return { list: next, moved: next !== list };
}

/** Drop: keeps the current arrangement. changed tells whether an undo entry is due. */
export function drop(list: TierList, carry: Carry): { list: TierList; changed: boolean } {
  const now = locate(list, carry.id);
  const changed = !!now && (now.c !== carry.origin.c || now.i !== carry.origin.i);
  return { list, changed };
}

/** Cancel: back to exactly the state before the pick-up. */
export function cancel(carry: Carry): TierList {
  return carry.before;
}

// ---- rows --------------------------------------------------------------------

export function addRow(list: TierList, label: string, color?: string): TierList {
  if (list.rows.length >= ROWS_MAX) return list;
  const c = normalizeColor(color) ?? NEW_ROW_COLORS[list.rows.length % NEW_ROW_COLORS.length];
  return { ...list, rows: [...list.rows, { id: uid("r"), label: cleanText(label, ROW_LABEL_MAX) || "?", color: c, items: [] }] };
}

/** Removes a row; its items go to the end of the pool. At least one row stays. */
export function removeRow(list: TierList, rowId: string): TierList {
  if (list.rows.length <= ROWS_MIN) return list;
  const row = list.rows.find((r) => r.id === rowId);
  if (!row) return list;
  return { ...list, rows: list.rows.filter((r) => r.id !== rowId), pool: [...list.pool, ...row.items] };
}

export function moveRow(list: TierList, from: number, to: number): TierList {
  if (from === to || !list.rows[from] || to < 0 || to >= list.rows.length) return list;
  const rows = list.rows.slice();
  const [r] = rows.splice(from, 1);
  rows.splice(to, 0, r);
  return { ...list, rows };
}

export function renameRow(list: TierList, rowId: string, label: string): TierList {
  return { ...list, rows: list.rows.map((r) => (r.id === rowId ? { ...r, label: cleanText(label, ROW_LABEL_MAX) } : r)) };
}

export function recolorRow(list: TierList, rowId: string, color: string): TierList {
  const c = normalizeColor(color);
  if (!c) return list;
  return { ...list, rows: list.rows.map((r) => (r.id === rowId ? { ...r, color: c } : r)) };
}

// ---- items -------------------------------------------------------------------

export function itemCount(list: TierList): number {
  return Object.keys(list.items).length;
}

/** Adds an item to the end of the pool. Needs a label or an image. */
export function addItem(list: TierList, label: string, image: string | null = null, id = uid("i")): TierList {
  const l = cleanText(label, LABEL_MAX);
  if ((!l && !image) || itemCount(list) >= ITEMS_MAX) return list;
  return { ...list, items: { ...list.items, [id]: { id, label: l, image } }, pool: [...list.pool, id] };
}

export function updateItem(list: TierList, id: string, patch: Partial<Pick<Item, "label" | "image">>): TierList {
  const it = list.items[id];
  if (!it) return list;
  const next = { ...it, ...patch, label: patch.label !== undefined ? cleanText(patch.label, LABEL_MAX) : it.label };
  if (!next.label && !next.image) return list;
  return { ...list, items: { ...list.items, [id]: next } };
}

export function removeItem(list: TierList, id: string): TierList {
  if (!list.items[id]) return list;
  const items = { ...list.items };
  delete items[id];
  return { ...list, items, rows: list.rows.map((r) => ({ ...r, items: r.items.filter((x) => x !== id) })), pool: list.pool.filter((x) => x !== id) };
}

/** Display name of an item (label, else "image n"). */
export function itemName(item: Item | undefined, imageWord: string): string {
  if (!item) return "?";
  return item.label || imageWord;
}
