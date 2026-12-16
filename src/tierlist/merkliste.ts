// Read-only view of the Spiele-Merkliste (consolecheat-ex6), same origin. Only getItem,
// inside try/catch; this tool never writes or removes that key.
export const MERKLISTE_KEY = "consolecheat-ex6-merkliste-v1";
export const MERKLISTE_SCHEMA = "consolecheat-ex6-merkliste";
const STATUSES = ["backlog", "playing", "completed", "wishlist"] as const;

/** Game names from the Merkliste, de-duplicated, at most 300. Any problem gives []. */
export function readMerkliste(storage: Pick<Storage, "getItem"> | null): string[] {
  try {
    if (!storage) return [];
    const raw = storage.getItem(MERKLISTE_KEY);
    if (raw === null) return [];
    const data = JSON.parse(raw) as { schema?: unknown; version?: unknown; lists?: Record<string, unknown> };
    if (!data || data.schema !== MERKLISTE_SCHEMA || data.version !== 1 || typeof data.lists !== "object" || data.lists === null) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const s of STATUSES) {
      const rows = (data.lists as Record<string, unknown>)[s];
      if (!Array.isArray(rows)) continue;
      for (const r of rows) {
        const name = r && typeof r === "object" && typeof (r as { name?: unknown }).name === "string" ? (r as { name: string }).name.replace(/\s+/g, " ").trim().slice(0, 60) : "";
        const key = name.toLocaleLowerCase("de");
        if (!name || seen.has(key)) continue;
        seen.add(key);
        out.push(name);
        if (out.length >= 300) return out;
      }
    }
    return out;
  } catch {
    return [];
  }
}
