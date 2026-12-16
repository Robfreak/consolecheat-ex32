// Validation shared by storage and JSON import, plus the JSON export (images included).
import { COLOR_RE, DATA_URL_RE_SAFE, IMAGE_LIMIT } from "./limits.ts";
import { ITEMS_MAX, LABEL_MAX, LISTS_MAX, ROWS_MAX, ROWS_MIN, ROW_LABEL_MAX, TITLE_MAX, cleanText, uid, type Item, type TierList } from "./model.ts";

export const FILE_FORMAT = "consolecheat-tierlist";
export const FILE_VERSION = 1;
export const JSON_MAX_BYTES = 10 * 1024 * 1024;

export type IoError = "size" | "json" | "format" | "version" | "lists" | "title" | "rows" | "row" | "color" | "items" | "item" | "image";
export type Bad = { ok: false; error: IoError; where?: string };

function plain(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export type ItemIn = { label: string; image: string | null };

function readItem(raw: unknown, where: string, strictImages: boolean): ItemIn | Bad | null {
  if (!plain(raw)) return { ok: false, error: "item", where };
  if (raw.label !== undefined && typeof raw.label !== "string") return { ok: false, error: "item", where };
  if (typeof raw.label === "string" && raw.label.length > 500) return { ok: false, error: "item", where };
  let image: string | null = null;
  if (raw.image !== undefined && raw.image !== null) {
    const ok = typeof raw.image === "string" && raw.image.length <= IMAGE_LIMIT && DATA_URL_RE_SAFE.test(raw.image);
    if (ok) image = raw.image as string;
    else if (strictImages) return { ok: false, error: "image", where };
  }
  const label = cleanText(raw.label ?? "", LABEL_MAX);
  if (!label && !image) return strictImages ? { ok: false, error: "item", where } : null;
  return { label, image };
}

/**
 * Validates one list in the portable shape { title, rows: [{ label, color, items: [item] }], pool: [item] }
 * and builds a TierList with fresh ids. strictImages=false drops bad images/items (storage)
 * instead of failing (import).
 */
export function readList(raw: unknown, where: string, strictImages: boolean): { ok: true; list: TierList } | Bad {
  if (!plain(raw)) return { ok: false, error: "lists", where };
  if (raw.title !== undefined && (typeof raw.title !== "string" || raw.title.length > 500)) return { ok: false, error: "title", where };
  if (!Array.isArray(raw.rows) || raw.rows.length < ROWS_MIN || raw.rows.length > ROWS_MAX) return { ok: false, error: "rows", where };
  const id = uid("l");
  const list: TierList = { id, title: cleanText(raw.title ?? "", TITLE_MAX), rows: [], pool: [], items: {} };
  let count = 0;
  const add = (it: ItemIn): string => {
    const iid = uid("i");
    list.items[iid] = { id: iid, ...it } as Item;
    count += 1;
    return iid;
  };
  for (let r = 0; r < raw.rows.length; r += 1) {
    const row = raw.rows[r];
    const w = where + " / " + (r + 1);
    if (!plain(row) || typeof row.label !== "string" || row.label.length > 200) return { ok: false, error: "row", where: w };
    const color = typeof row.color === "string" ? row.color.toLowerCase() : "";
    if (!COLOR_RE.test(color)) return { ok: false, error: "color", where: w };
    if (row.items !== undefined && !Array.isArray(row.items)) return { ok: false, error: "row", where: w };
    const ids: string[] = [];
    for (let k = 0; k < ((row.items as unknown[]) ?? []).length; k += 1) {
      const it = readItem((row.items as unknown[])[k], w + "." + (k + 1), strictImages);
      if (it === null) continue;
      if ("ok" in it) return it;
      ids.push(add(it));
    }
    list.rows.push({ id: uid("r"), label: cleanText(row.label, ROW_LABEL_MAX), color, items: ids });
  }
  if (raw.pool !== undefined && !Array.isArray(raw.pool)) return { ok: false, error: "items", where };
  for (let k = 0; k < ((raw.pool as unknown[]) ?? []).length; k += 1) {
    const it = readItem((raw.pool as unknown[])[k], where + " / pool." + (k + 1), strictImages);
    if (it === null) continue;
    if ("ok" in it) return it;
    list.pool.push(add(it));
  }
  if (count > ITEMS_MAX) return { ok: false, error: "items", where };
  return { ok: true, list };
}

export function listToPortable(list: TierList) {
  const it = (id: string) => ({ label: list.items[id]?.label ?? "", image: list.items[id]?.image ?? null });
  return { title: list.title, rows: list.rows.map((r) => ({ label: r.label, color: r.color, items: r.items.map(it) })), pool: list.pool.map(it) };
}

export function exportJson(lists: TierList[]): string {
  return JSON.stringify({ format: FILE_FORMAT, version: FILE_VERSION, lists: lists.map(listToPortable) }, null, 2);
}

export type ImportOk = { ok: true; lists: TierList[]; items: number; images: number };

/** Parses an exported file. Strict: any invalid part rejects the whole file. Never throws. */
export function importJson(text: unknown): ImportOk | Bad {
  if (typeof text !== "string") return { ok: false, error: "json" };
  if (text.length > JSON_MAX_BYTES) return { ok: false, error: "size" };
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return { ok: false, error: "json" };
  }
  if (!plain(data) || data.format !== FILE_FORMAT) return { ok: false, error: "format" };
  if (data.version !== FILE_VERSION) return { ok: false, error: "version" };
  if (!Array.isArray(data.lists) || data.lists.length < 1 || data.lists.length > LISTS_MAX) return { ok: false, error: "lists" };
  const lists: TierList[] = [];
  for (let i = 0; i < data.lists.length; i += 1) {
    const r = readList(data.lists[i], String(i + 1), true);
    if (!r.ok) return r;
    lists.push(r.list);
  }
  let items = 0;
  let images = 0;
  for (const l of lists) for (const it of Object.values(l.items)) {
    items += 1;
    if (it.image) images += 1;
  }
  return { ok: true, lists, items, images };
}
