// Browser-only PNG rendering. Images are data URLs decoded with createImageBitmap, so the
// canvas is never tainted. Fonts are self-hosted and loaded before drawing.
import { dataUrlToBlob } from "./images.ts";
import type { TierList } from "./model.ts";
import { LABEL_SIZE, LABEL_W, PAD, SCALE, layout, wrap, type Layout } from "./png.ts";

const TITLE_FONT = '600 26px "Outfit", sans-serif';
const LABEL_FONT = '600 30px "Outfit", sans-serif';
const CARD_FONT = '600 13px "Source Sans 3", sans-serif';

function round(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

async function bitmapOf(url: string | null): Promise<ImageBitmap | null> {
  if (!url) return null;
  const blob = dataUrlToBlob(url);
  if (!blob) return null;
  try {
    return await createImageBitmap(blob);
  } catch {
    return null;
  }
}

export async function renderPng(list: TierList, opts: { hidePool: boolean; poolLabel: string; titleFallback: string }): Promise<{ blob: Blob; width: number; height: number; layout: Layout }> {
  if (document.fonts) {
    await Promise.all([document.fonts.load(TITLE_FONT), document.fonts.load(LABEL_FONT), document.fonts.load(CARD_FONT)]).catch(() => undefined);
    await document.fonts.ready;
  }
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  const measureWith = (font: string) => (t: string) => {
    ctx.font = font;
    return ctx.measureText(t).width;
  };
  const lay = layout(list, { ...opts, measure: measureWith(CARD_FONT), labelFont: measureWith(LABEL_FONT) });
  canvas.width = lay.width * SCALE;
  canvas.height = lay.height * SCALE;
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = "#10141c";
  ctx.fillRect(0, 0, lay.width, lay.height);
  ctx.fillStyle = "#f3f5f8";
  ctx.font = TITLE_FONT;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(lay.title, 16, 16 + 24);
  const bitmaps = new Map<string, ImageBitmap | null>();
  for (const r of lay.rows) for (const c of r.cards) if (c.image && !bitmaps.has(c.id)) bitmaps.set(c.id, await bitmapOf(c.image));
  for (const r of lay.rows) {
    ctx.fillStyle = "#171c27";
    ctx.fillRect(16, r.y, lay.width - 32, r.h);
    ctx.fillStyle = r.color;
    ctx.fillRect(PAD, r.y, LABEL_W, r.h);
    ctx.fillStyle = r.text;
    ctx.font = r.labelSize === LABEL_SIZE ? LABEL_FONT : `600 ${r.labelSize}px "Outfit", sans-serif`;
    ctx.textAlign = "center";
    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD, r.y, LABEL_W, r.h);
    ctx.clip();
    const lh = Math.round(r.labelSize * 1.15);
    const mid = r.y + r.h / 2 - ((r.labelLines.length - 1) * lh) / 2;
    r.labelLines.forEach((line, k) => ctx.fillText(line, PAD + LABEL_W / 2, mid + k * lh));
    ctx.restore();
    for (const c of r.cards) {
      const bmp = bitmaps.get(c.id) ?? null;
      ctx.save();
      round(ctx, c.x, c.y, c.size, c.size, 8);
      ctx.fillStyle = "#2a3344";
      ctx.fill();
      ctx.clip();
      ctx.font = CARD_FONT;
      ctx.textAlign = "center";
      const label = (list.items[c.id]?.label ?? "").trim();
      if (bmp) {
        const strip = label ? 20 : 0;
        const box = c.size - strip;
        const s = Math.min(box / bmp.width, box / bmp.height);
        const w = bmp.width * s;
        const h = bmp.height * s;
        ctx.drawImage(bmp, c.x + (c.size - w) / 2, c.y + (box - h) / 2, w, h);
        if (label) {
          ctx.fillStyle = "rgba(0,0,0,0.72)";
          ctx.fillRect(c.x, c.y + c.size - strip, c.size, strip);
          ctx.fillStyle = "#ffffff";
          ctx.fillText(c.label, c.x + c.size / 2, c.y + c.size - strip / 2);
        }
      } else {
        // Text card (also the fallback when an image is missing or broken).
        const lines = wrap(label || "?", c.size - 10, 4, measureWith(CARD_FONT));
        ctx.fillStyle = "#f3f5f8";
        const lh = 16;
        const top = c.y + c.size / 2 - ((lines.length - 1) * lh) / 2;
        lines.forEach((l, k) => ctx.fillText(l, c.x + c.size / 2, top + k * lh));
      }
      ctx.restore();
    }
  }
  for (const b of bitmaps.values()) b?.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
  if (!blob) throw new Error("toBlob");
  return { blob, width: canvas.width, height: canvas.height, layout: lay };
}
