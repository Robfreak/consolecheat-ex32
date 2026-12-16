// PNG export: layout is pure (tested), drawing happens on a canvas by hand at 2x.
import { textOn, type TierList } from "./model.ts";

export const EXPORT_WIDTH = 1200;
export const SCALE = 2;
export const PAD = 16;
export const TITLE_H = 56;
export const LABEL_W = 120;
export const CARD = 96;
export const GAP = 6;
export const POOL_COLOR = "#3a4252";

export type Measure = (text: string) => number;

/** Shortens text with "…" so it fits maxWidth. */
export function ellipsize(text: string, maxWidth: number, measure: Measure): string {
  if (measure(text) <= maxWidth) return text;
  const chars = [...text];
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(chars.slice(0, mid).join("").trimEnd() + "…") <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo === 0 ? "…" : chars.slice(0, lo).join("").trimEnd() + "…";
}

export const LABEL_SIZE = 30;
export const LABEL_SIZE_MIN = 16;
export const LABEL_MAX_LINES = 2;
export const LABEL_PAD = 12;

export type LabelFit = { lines: string[]; size: number };

/**
 * Fits a row/pool label into maxWidth:
 * 1. shrink the font from LABEL_SIZE down to LABEL_SIZE_MIN (1 px steps) until the whole label fits on one line;
 * 2. otherwise wrap into up to LABEL_MAX_LINES lines at LABEL_SIZE_MIN (at spaces, or inside a long word);
 * 3. only then shorten the last line with "…".
 * measure is at LABEL_SIZE; widths scale linearly with the font size.
 */
export function fitLabel(raw: string, maxWidth: number, measure: Measure): LabelFit {
  const text = raw || "?";
  for (let size = LABEL_SIZE; size >= LABEL_SIZE_MIN; size -= 1) {
    if ((measure(text) * size) / LABEL_SIZE <= maxWidth) return { lines: [text], size };
  }
  const size = LABEL_SIZE_MIN;
  const k = LABEL_SIZE / size; // widths at size, compared against maxWidth: measure(t) <= maxWidth * k
  const limit = maxWidth * k;
  const chars = [...text];
  let best: [string, string] | null = null;
  let bestScore = -Infinity;
  for (let i = 1; i < chars.length; i += 1) {
    const a = chars.slice(0, i).join("").trimEnd();
    const b = chars.slice(i).join("").trimStart();
    if (!a || !b || measure(a) > limit || measure(b) > limit) continue;
    const atSpace = chars[i - 1] === " " || chars[i] === " ";
    const score = (atSpace ? 1e6 : 0) - Math.abs(measure(a) - measure(b));
    if (score > bestScore) {
      bestScore = score;
      best = [a, b];
    }
  }
  if (best) return { lines: best, size };
  // Does not fit on two lines: fill the first line, shorten the rest on the second.
  let cut = 1;
  while (cut < chars.length && measure(chars.slice(0, cut + 1).join("")) <= limit) cut += 1;
  const first = chars.slice(0, cut).join("").trimEnd();
  const rest = chars.slice(cut).join("").trimStart();
  return { lines: [first, ellipsize(rest, limit, measure)], size };
}

export type CardBox = { id: string; x: number; y: number; size: number; label: string; image: string | null };
export type RowBox = { y: number; h: number; label: string; labelLines: string[]; labelSize: number; color: string; text: string; cards: CardBox[] };
export type Layout = { width: number; height: number; title: string; rows: RowBox[] };

export function perLine(width = EXPORT_WIDTH): number {
  return Math.max(1, Math.floor((width - 2 * PAD - LABEL_W - GAP + GAP) / (CARD + GAP)));
}

/** CSS-pixel layout. The canvas is width*SCALE x height*SCALE. */
export function layout(list: TierList, opts: { hidePool: boolean; poolLabel: string; titleFallback: string; measure: Measure; labelFont?: Measure }): Layout {
  const n = perLine();
  const rows: RowBox[] = [];
  let y = PAD + TITLE_H;
  const src = list.rows.map((r) => ({ label: r.label, color: r.color, items: r.items }));
  if (!opts.hidePool) src.push({ label: opts.poolLabel, color: POOL_COLOR, items: list.pool });
  for (const r of src) {
    const lines = Math.max(1, Math.ceil(r.items.length / n));
    const h = lines * (CARD + GAP) + GAP;
    const x0 = PAD + LABEL_W + GAP;
    const cards = r.items.map((id, k) => {
      const it = list.items[id];
      return {
        id,
        x: x0 + (k % n) * (CARD + GAP),
        y: y + GAP + Math.floor(k / n) * (CARD + GAP),
        size: CARD,
        label: it ? ellipsize(it.label, CARD - 8, opts.measure) : "?",
        image: it?.image ?? null,
      };
    });
    const fit = fitLabel(r.label || "?", LABEL_W - LABEL_PAD, opts.labelFont ?? opts.measure);
    rows.push({ y, h, label: fit.lines.join(" "), labelLines: fit.lines, labelSize: fit.size, color: r.color, text: textOn(r.color), cards });
    y += h + GAP;
  }
  return { width: EXPORT_WIDTH, height: y - GAP + PAD, title: ellipsize(list.title || opts.titleFallback, EXPORT_WIDTH - 2 * PAD, opts.labelFont ?? opts.measure), rows };
}

export function fileName(title: string): string {
  const slug = title.normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 60);
  return "tierlist" + (slug ? "-" + slug : "");
}

/** Word wrap into at most maxLines lines; the last line is shortened with "…". */
export function wrap(text: string, maxWidth: number, maxLines: number, measure: Measure): string[] {
  const words = text.split(" ").filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (let w = 0; w < words.length; w += 1) {
    const cand = cur ? cur + " " + words[w] : words[w];
    if (measure(cand) <= maxWidth || !cur) {
      cur = cand;
      continue;
    }
    lines.push(cur);
    cur = words[w];
    if (lines.length === maxLines - 1) {
      cur = words.slice(w).join(" ");
      break;
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, maxLines).map((l) => ellipsize(l, maxWidth, measure));
}
