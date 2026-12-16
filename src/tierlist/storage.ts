// Own localStorage key for the Tier-List-Maker. Saved only after a real change.
import { listToPortable, readList } from "./io.ts";
import { LISTS_MAX, newList, type TierList } from "./model.ts";

export const STORE_KEY = "consolecheat-tierlist-v1";
export const STORE_SCHEMA = "consolecheat-tierlist";
export const STORE_VERSION = 1;
export const LANG_KEY = "consolecheat-lang";
export const THEME_KEY = "consolecheat-theme";
/** Typical localStorage budget per origin (characters). Shown as a guide only. */
export const STORAGE_BUDGET = 5 * 1024 * 1024;

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type Store = { lists: TierList[]; active: string; hidePool: boolean };
export type LoadStatus = "ok" | "empty" | "corrupt" | "blocked";

export function defaultStore(title = "Tier-List"): Store {
  const list = newList(title);
  return { lists: [list], active: list.id, hidePool: false };
}

function plain(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Strict on schema/version and needs at least one valid list; tolerant per list and per image. */
export function parseStore(raw: string): Store | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!plain(data) || data.schema !== STORE_SCHEMA || data.version !== STORE_VERSION || !Array.isArray(data.lists)) return null;
  const lists: TierList[] = [];
  for (const l of data.lists.slice(0, LISTS_MAX)) {
    const r = readList(l, "", false);
    if (r.ok) lists.push(r.list);
  }
  if (!lists.length) return null;
  const idx = typeof data.active === "number" && Number.isInteger(data.active) && data.active >= 0 && data.active < lists.length ? data.active : 0;
  return { lists, active: lists[idx].id, hidePool: data.hidePool === true };
}

export function serializeStore(store: Store): string {
  const active = Math.max(0, store.lists.findIndex((l) => l.id === store.active));
  return JSON.stringify({ schema: STORE_SCHEMA, version: STORE_VERSION, active, hidePool: store.hidePool, lists: store.lists.map(listToPortable) });
}

export function loadStore(storage: Pick<Storage, "getItem"> | null, title?: string): { store: Store; status: LoadStatus; raw: string | null } {
  if (!storage) return { store: defaultStore(title), status: "blocked", raw: null };
  let raw: string | null;
  try {
    raw = storage.getItem(STORE_KEY);
  } catch {
    return { store: defaultStore(title), status: "blocked", raw: null };
  }
  if (raw === null) return { store: defaultStore(title), status: "empty", raw: null };
  const store = parseStore(raw);
  // A corrupt value stays untouched until the next real change overwrites it.
  return store ? { store, status: "ok", raw: serializeStore(store) } : { store: defaultStore(title), status: "corrupt", raw: null };
}

export function isQuotaError(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const x = e as { name?: string; code?: number };
  return x.name === "QuotaExceededError" || x.name === "NS_ERROR_DOM_QUOTA_REACHED" || x.code === 22 || x.code === 1014;
}

export type SaveStatus = "ok" | "quota" | "blocked";

export function saveRaw(storage: Pick<Storage, "setItem"> | null, raw: string): SaveStatus {
  if (!storage) return "blocked";
  try {
    storage.setItem(STORE_KEY, raw);
    return "ok";
  } catch (e) {
    return isQuotaError(e) ? "quota" : "blocked";
  }
}

export type PersistResult = { status: "unchanged" | "ok" | "imageDropped" | "unsaved" | "blocked"; store: Store; raw: string | null };

/**
 * Saves a change. Nothing is written when the serialized state equals the last saved one.
 * On a quota error, an optional fallback (the same change without the new image) is tried:
 * "imageDropped" = saved without the image. If that fails too, the change stays on screen
 * but unsaved ("unsaved"), and the UI says so. Data is never dropped silently.
 */
export function persist(storage: Pick<Storage, "setItem"> | null, next: Store, lastRaw: string | null, fallback?: Store): PersistResult {
  const raw = serializeStore(next);
  if (raw === lastRaw) return { status: "unchanged", store: next, raw };
  const s = saveRaw(storage, raw);
  if (s === "ok") return { status: "ok", store: next, raw };
  if (s === "blocked") return { status: "blocked", store: next, raw: lastRaw };
  if (fallback) {
    const fraw = serializeStore(fallback);
    if (saveRaw(storage, fraw) === "ok") return { status: "imageDropped", store: fallback, raw: fraw };
  }
  return { status: "unsaved", store: next, raw: lastRaw };
}

/** Removes only consolecheat-tierlist-v1. */
export function resetStore(storage: Pick<Storage, "removeItem">): boolean {
  try {
    storage.removeItem(STORE_KEY);
    return true;
  } catch {
    return false;
  }
}
