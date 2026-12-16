// Shared limits without imports (avoids cycles).
export const COLOR_RE = /^#[0-9a-f]{6}$/;
/** Same as images.ts DATA_URL_RE: only raster data URLs, base64. */
export const DATA_URL_RE_SAFE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/;
/** Images in stored/imported files may be at most this long (characters). */
export const IMAGE_LIMIT = 200_000;
