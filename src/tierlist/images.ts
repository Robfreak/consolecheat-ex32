// Local images: type check by magic bytes, decode with createImageBitmap, downscale to
// about 128 px on a canvas and store as a WebP (or JPEG) data URL at quality ~0.8.
// Nothing is uploaded. SVG is rejected (it is text, can carry scripts and has no pixels).

export const IMAGE_SIZE = 128;
export const IMAGE_QUALITY = 0.8;
export const FILE_MAX_BYTES = 15 * 1024 * 1024;
/** Upper bound for one stored image (characters of the data URL). */
export const IMAGE_MAX_CHARS = 60_000;
export const ACCEPTED = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export const ACCEPT_ATTR = ".png,.jpg,.jpeg,.webp,.gif,image/png,image/jpeg,image/webp,image/gif";
export const DATA_URL_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/;

export type ImageError = "type" | "size" | "decode" | "big";

/** Real type from the first bytes (PNG, JPEG, GIF, WebP), else null. */
export function sniff(bytes: Uint8Array): (typeof ACCEPTED)[number] | null {
  const b = bytes;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return "image/gif";
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

/** Accepts only PNG/JPEG/WebP/GIF by declared type (if any) and by content. */
export function checkFile(declared: string, size: number, head: Uint8Array): { ok: true; type: string } | { ok: false; error: ImageError } {
  if (size > FILE_MAX_BYTES) return { ok: false, error: "size" };
  const d = (declared || "").toLowerCase();
  if (d && !(ACCEPTED as readonly string[]).includes(d)) return { ok: false, error: "type" };
  const real = sniff(head);
  if (!real) return { ok: false, error: "type" };
  return { ok: true, type: real };
}

/** Fits w x h into max x max, keeps the aspect ratio, never upscales. */
export function fitSize(w: number, h: number, max = IMAGE_SIZE): { w: number; h: number } {
  if (!(w > 0) || !(h > 0)) return { w: 1, h: 1 };
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** Name of a file without extension, as a default label. */
export function labelFromFile(name: string): string {
  return name.replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/[_-]+/g, " ").trim();
}

/** Browser only: file -> small data URL. */
export async function fileToDataUrl(file: File): Promise<{ ok: true; url: string } | { ok: false; error: ImageError }> {
  let head: Uint8Array;
  try {
    head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  } catch {
    return { ok: false, error: "decode" };
  }
  const check = checkFile(file.type, file.size, head);
  if (!check.ok) return check;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { ok: false, error: "decode" };
  }
  try {
    const { w, h } = fitSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { ok: false, error: "decode" };
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, w, h);
    let url = canvas.toDataURL("image/webp", IMAGE_QUALITY);
    if (!url.startsWith("data:image/webp")) {
      // No WebP encoder (older Safari): JPEG on white, since JPEG has no alpha.
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      url = canvas.toDataURL("image/jpeg", IMAGE_QUALITY);
    }
    if (url.length > IMAGE_MAX_CHARS) url = canvas.toDataURL(url.startsWith("data:image/webp") ? "image/webp" : "image/jpeg", 0.5);
    if (url.length > IMAGE_MAX_CHARS || !DATA_URL_RE.test(url)) return { ok: false, error: "big" };
    return { ok: true, url };
  } finally {
    bitmap.close();
  }
}

/** data: URL -> Blob without fetch (for createImageBitmap in the PNG export). */
export function dataUrlToBlob(url: string): Blob | null {
  const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,(.*)$/.exec(url);
  if (!m) return null;
  try {
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: m[1] });
  } catch {
    return null;
  }
}
