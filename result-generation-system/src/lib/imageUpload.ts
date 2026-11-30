/**
 * lib/imageUpload.ts
 *
 * Turns ANY image file a user picks (JPG, PNG, GIF, WebP, AVIF, BMP, ICO, SVG,
 * iPhone HEIC/HEIF, TIFF, …) into one small, web-safe JPEG data URL that is
 * cheap to store and renders everywhere.
 *
 * Why this exists
 * ───────────────
 * The old student-photo code drew the file onto a <canvas> through an <img>
 * element, which only works for formats the *browser* happens to decode.
 * Anything else — most importantly iPhone photos (HEIC), but also TIFF, or
 * files whose MIME type is empty/wrong — failed with "Unsupported image
 * format". This module:
 *
 *   1. Identifies the file from its first bytes (magic numbers), so a wrong
 *      or missing extension / MIME type doesn't matter.
 *   2. Tries the browser's own decoder first (fast; also honours the camera's
 *      EXIF rotation so portrait photos aren't sideways).
 *   3. Falls back to bundled decoders when the browser can't read the file:
 *      HEIC/HEIF (`heic-to`) and TIFF (`utif`). Both are loaded lazily, so
 *      they cost nothing unless someone actually picks such a file.
 *   4. Scales the picture down and re-encodes it as JPEG, stepping quality /
 *      size down until it fits the storage budget (see `maxChars`).
 */

/** Value for an <input type="file" accept="…">: every image type, by MIME and by extension. */
export const IMAGE_ACCEPT = [
  'image/*',
  '.jpg', '.jpeg', '.jpe', '.jfif', '.png', '.apng', '.gif', '.webp', '.avif',
  '.bmp', '.ico', '.cur', '.svg', '.tif', '.tiff', '.heic', '.heif', '.hif',
  '.jp2', '.jxl',
].join(',');

export class ImageUploadError extends Error {
  code: 'not-image' | 'empty' | 'too-large' | 'undecodable';
  constructor(code: ImageUploadError['code'], message: string) {
    super(message);
    this.name = 'ImageUploadError';
    this.code = code;
  }
}

export interface ProcessImageOptions {
  /** Longest side of the output in px. Default 400. */
  maxSize?: number;
  /** Starting JPEG quality 0-1. Default 0.85. */
  quality?: number;
  /**
   * Upper bound on the data-URL length (characters). Default 45 000 — safely
   * under the 50 000-character Google Sheets cell limit that the backend's
   * overflow store has to respect.
   */
  maxChars?: number;
  /** Reject source files bigger than this many bytes. Default 40 MB. */
  maxFileBytes?: number;
}

export interface ProcessedImage {
  dataUrl: string;
  width: number;
  height: number;
  originalName: string;
  originalType: string;
  originalSize: number;
  /** Human label of the detected source format, e.g. "HEIC". */
  detectedFormat: string;
}

// ─── Format detection ────────────────────────────────────────────────────────

type Kind =
  | 'jpeg' | 'png' | 'gif' | 'webp' | 'bmp' | 'ico' | 'tiff' | 'heic' | 'avif' | 'svg'
  | 'jp2' | 'jxl' | 'unknown';

const EXT_TO_KIND: Record<string, Kind> = {
  jpg: 'jpeg', jpeg: 'jpeg', jpe: 'jpeg', jfif: 'jpeg', png: 'png', apng: 'png', gif: 'gif',
  webp: 'webp', avif: 'avif', bmp: 'bmp', ico: 'ico', cur: 'ico', svg: 'svg',
  tif: 'tiff', tiff: 'tiff', heic: 'heic', heif: 'heic', hif: 'heic', jp2: 'jp2', jxl: 'jxl',
};

const KIND_LABEL: Record<Kind, string> = {
  jpeg: 'JPEG', png: 'PNG', gif: 'GIF', webp: 'WebP', bmp: 'BMP', ico: 'ICO', tiff: 'TIFF',
  heic: 'HEIC', avif: 'AVIF', svg: 'SVG', jp2: 'JPEG 2000', jxl: 'JPEG XL', unknown: 'image',
};

function extensionOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name || '');
  return m ? m[1].toLowerCase() : '';
}

const ascii = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...Array.from(bytes.slice(start, end)));

/** Identify a file from its leading bytes. Exported for tests. */
export function sniffBytes(bytes: Uint8Array): Kind {
  const b = bytes;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 4) === 'PNG') return 'png';
  if (b.length >= 6 && ascii(b, 0, 3) === 'GIF') return 'gif';
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'webp';
  if (b.length >= 2 && b[0] === 0x42 && b[1] === 0x4d) return 'bmp';
  if (b.length >= 4 && b[0] === 0 && b[1] === 0 && (b[2] === 1 || b[2] === 2) && b[3] === 0) return 'ico';
  if (
    b.length >= 4 &&
    ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a && b[3] === 0) ||
      (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0 && b[3] === 0x2a))
  ) return 'tiff';
  if (b.length >= 12 && ascii(b, 4, 8) === 'ftyp') {
    const brand = ascii(b, 8, 12);
    if (['avif', 'avis'].includes(brand)) return 'avif';
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'].includes(brand)) return 'heic';
  }
  if (b.length >= 12 && b[0] === 0 && b[1] === 0 && b[2] === 0 && b[3] === 0x0c && ascii(b, 4, 8) === 'jP  ') return 'jp2';
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0x0a) return 'jxl';
  const head = ascii(b, 0, Math.min(b.length, 512)).toLowerCase();
  if (head.includes('<svg') || (head.trimStart().startsWith('<?xml') && head.includes('svg'))) return 'svg';
  return 'unknown';
}

/** Leading bytes of common NON-image files, so e.g. a PDF renamed ".jpg" is rejected clearly. */
export function looksLikeKnownNonImage(b: Uint8Array): boolean {
  if (b.length >= 4 && ascii(b, 0, 4) === '%PDF') return true;                       // PDF
  if (b.length >= 2 && b[0] === 0x50 && b[1] === 0x4b) return true;                  // ZIP / Office / APK
  if (b.length >= 2 && b[0] === 0x4d && b[1] === 0x5a) return true;                  // Windows executable
  if (b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b) return true;                  // gzip
  if (b.length >= 4 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return true; // legacy Office
  const head = ascii(b, 0, Math.min(b.length, 64)).trimStart().toLowerCase();
  return head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('{\\rtf');
}

async function detectKind(file: File): Promise<Kind> {
  let kind: Kind = 'unknown';
  try {
    const head = new Uint8Array(await file.slice(0, 512).arrayBuffer());
    kind = sniffBytes(head);
    if (kind === 'unknown' && looksLikeKnownNonImage(head)) return 'unknown';
  } catch { /* fall through to name / MIME */ }
  if (kind !== 'unknown') return kind;

  const byExt = EXT_TO_KIND[extensionOf(file.name)];
  if (byExt) return byExt;

  const mime = (file.type || '').toLowerCase();
  if (mime === 'image/heic' || mime === 'image/heif') return 'heic';
  if (mime === 'image/tiff') return 'tiff';
  if (mime.startsWith('image/')) return 'jpeg'; // some image/* we can't name — let the decoder decide
  return 'unknown';
}

// ─── Decoding ────────────────────────────────────────────────────────────────

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup?: () => void;
}

/** The browser's own decoder (handles EXIF rotation where supported). */
async function decodeNative(blob: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      if (bmp.width > 0 && bmp.height > 0) {
        return { source: bmp, width: bmp.width, height: bmp.height, cleanup: () => bmp.close() };
      }
      bmp.close();
    } catch { /* e.g. SVG or unsupported type — try <img> below */ }
  }
  return new Promise<Decoded>((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      // SVGs without intrinsic size report 0 in some browsers.
      const width = img.naturalWidth || img.width || 512;
      const height = img.naturalHeight || img.height || 512;
      resolve({ source: img, width, height, cleanup: () => URL.revokeObjectURL(url) });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('native decode failed'));
    };
    img.src = url;
  });
}

async function decodeHeic(blob: Blob): Promise<Decoded> {
  const { heicTo } = await import('heic-to');
  try {
    const bmp = await heicTo({ blob, type: 'bitmap' });
    return { source: bmp, width: bmp.width, height: bmp.height, cleanup: () => bmp.close() };
  } catch {
    // Some browsers can't build an ImageBitmap from the decoder output —
    // ask for a JPEG blob instead and decode that normally.
    const jpeg = await heicTo({ blob, type: 'image/jpeg', quality: 0.92 });
    return decodeNative(jpeg);
  }
}

const MAX_TIFF_PIXELS = 80_000_000;

async function decodeTiff(blob: Blob): Promise<Decoded> {
  const mod: any = await import('utif');
  const UTIF = mod.default ?? mod;
  const buffer = await blob.arrayBuffer();
  const ifds = UTIF.decode(buffer);
  if (!ifds || !ifds.length) throw new Error('empty tiff');
  const ifd = ifds[0];
  UTIF.decodeImage(buffer, ifd);
  const width: number = ifd.width;
  const height: number = ifd.height;
  if (!width || !height) throw new Error('empty tiff');
  if (width * height > MAX_TIFF_PIXELS) throw new Error('tiff too large');
  const rgba: Uint8Array = UTIF.toRGBA8(ifd);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');
  const pixels = new Uint8ClampedArray(rgba.length); // fresh ArrayBuffer-backed copy
  pixels.set(rgba);
  ctx.putImageData(new ImageData(pixels, width, height), 0, 0);
  return { source: canvas, width, height };
}

async function decodeAny(file: File, kind: Kind): Promise<Decoded> {
  // 1) Whatever the browser can read natively (Safari also reads HEIC/TIFF).
  try {
    return await decodeNative(file);
  } catch { /* fall back below */ }

  // 2) Formats browsers commonly can't read — use the bundled decoders.
  if (kind === 'heic') return decodeHeic(file);
  if (kind === 'tiff') return decodeTiff(file);

  // 3) Nothing worked. One last attempt by content for mislabelled files:
  //    e.g. a HEIC saved as ".jpg", which sniffing already catches, so this
  //    only matters when the bytes were unrecognisable.
  throw new Error('undecodable');
}

// ─── Scaling + encoding ──────────────────────────────────────────────────────

/** Downscale in halving steps (much better quality than one big jump). */
function drawScaled(src: CanvasImageSource, sw: number, sh: number, tw: number, th: number): HTMLCanvasElement {
  let current: CanvasImageSource = src;
  let cw = sw;
  let ch = sh;
  while (cw / 2 >= tw && ch / 2 >= th) {
    const nw = Math.max(1, Math.floor(cw / 2));
    const nh = Math.max(1, Math.floor(ch / 2));
    const step = document.createElement('canvas');
    step.width = nw;
    step.height = nh;
    const sctx = step.getContext('2d');
    if (!sctx) throw new Error('canvas unavailable');
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(current, 0, 0, nw, nh);
    current = step;
    cw = nw;
    ch = nh;
  }
  const out = document.createElement('canvas');
  out.width = tw;
  out.height = th;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');
  ctx.fillStyle = '#ffffff'; // JPEG has no alpha — flatten transparency onto white
  ctx.fillRect(0, 0, tw, th);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(current, 0, 0, tw, th);
  return out;
}

function encode(decoded: Decoded, maxSize: number, quality: number, maxChars: number) {
  let longest = Math.min(maxSize, Math.max(decoded.width, decoded.height));
  let q = quality;
  let best = '';
  let dims = { w: 1, h: 1 };
  // Try quality first, then shrink the picture, until it fits the budget.
  for (let attempt = 0; attempt < 12; attempt++) {
    const scale = longest / Math.max(decoded.width, decoded.height);
    const w = Math.max(1, Math.round(decoded.width * scale));
    const h = Math.max(1, Math.round(decoded.height * scale));
    const canvas = drawScaled(decoded.source, decoded.width, decoded.height, w, h);
    best = canvas.toDataURL('image/jpeg', q);
    dims = { w, h };
    if (best.length <= maxChars) break;
    if (q > 0.55) q = Math.max(0.55, q - 0.1);
    else longest = Math.max(64, Math.round(longest * 0.85));
  }
  return { dataUrl: best, ...dims };
}

// ─── Public API ──────────────────────────────────────────────────────────────

/** True when the file is (or very likely is) an image, by bytes, extension or MIME type. */
export async function looksLikeImage(file: File): Promise<boolean> {
  return (await detectKind(file)) !== 'unknown';
}

/**
 * Reads any image file and returns a compressed JPEG data URL.
 * Throws {@link ImageUploadError} with a message that is safe to show to the user.
 */
export async function processImageFile(file: File, options: ProcessImageOptions = {}): Promise<ProcessedImage> {
  const { maxSize = 400, quality = 0.85, maxChars = 45_000, maxFileBytes = 40 * 1024 * 1024 } = options;

  if (!file || file.size === 0) {
    throw new ImageUploadError('empty', 'That file is empty. Please choose a different photo.');
  }
  if (file.size > maxFileBytes) {
    throw new ImageUploadError(
      'too-large',
      `That image is larger than ${Math.round(maxFileBytes / (1024 * 1024))} MB. Please choose a smaller one.`
    );
  }

  const kind = await detectKind(file);
  if (kind === 'unknown') {
    throw new ImageUploadError(
      'not-image',
      "That file doesn't look like an image. Please choose a photo (JPG, PNG, HEIC, WebP, GIF, TIFF, …)."
    );
  }

  let decoded: Decoded | null = null;
  try {
    decoded = await decodeAny(file, kind);
    const out = encode(decoded, maxSize, quality, maxChars);
    return {
      dataUrl: out.dataUrl,
      width: out.w,
      height: out.h,
      originalName: file.name,
      originalType: file.type,
      originalSize: file.size,
      detectedFormat: KIND_LABEL[kind],
    };
  } catch (err) {
    if (err instanceof ImageUploadError) throw err;
    throw new ImageUploadError(
      'undecodable',
      `We couldn't open this ${KIND_LABEL[kind]} file — it may be damaged or not really an image. ` +
        'Please try another photo, or open it and save a copy as JPG or PNG.'
    );
  } finally {
    decoded?.cleanup?.();
  }
}
