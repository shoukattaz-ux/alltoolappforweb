/**
 * Watermark and page-number stamping for pdf-lib documents. Geometry is done in "visual" space (the page as a viewer shows it,
 * origin bottom-left) and converted to the page's raw coordinates, so pages with /Rotate or an offset MediaBox come out right.
 */
import { PDFDocument, PDFPage, PDFImage, StandardFonts, degrees, rgb } from 'pdf-lib';

export interface Box { x: number; y: number; width: number; height: number }
export type PageRotation = 0 | 90 | 180 | 270;

export interface PageGeometry {
  /** Visible width and height (swapped for pages rotated by 90 or 270). */
  vw: number; vh: number; rotation: PageRotation;
  /** Converts a visual point and a visual angle (degrees, counter-clockwise) to raw page coordinates and angle. */
  toRaw(vx: number, vy: number, angle?: number): { x: number; y: number; angle: number };
}

export function pageGeometry(box: Box, rotation: number): PageGeometry {
  const rot = ((((Math.round(rotation / 90) * 90) % 360) + 360) % 360) as PageRotation;
  const W = box.width, H = box.height;
  const vw = rot === 90 || rot === 270 ? H : W, vh = rot === 90 || rot === 270 ? W : H;
  return {
    vw, vh, rotation: rot,
    toRaw(vx, vy, angle = 0) {
      let x: number, y: number;
      if (rot === 0) { x = vx; y = vy; } else if (rot === 90) { x = W - vy; y = vx; } else if (rot === 180) { x = W - vx; y = H - vy; } else { x = vy; y = H - vx; }
      return { x: box.x + x, y: box.y + y, angle: (((angle + rot) % 360) + 360) % 360 };
    },
  };
}

const rad = (d: number) => (d * Math.PI) / 180;
/** Lower-left corner of a w x h rectangle, rotated by `angle` degrees about its own centre, whose centre sits at (cx, cy). */
export function cornerForCentre(cx: number, cy: number, w: number, h: number, angle: number) {
  const c = Math.cos(rad(angle)), s = Math.sin(rad(angle));
  return { x: cx - (w / 2) * c + (h / 2) * s, y: cy - (w / 2) * s - (h / 2) * c };
}
/** Axis-aligned size of a w x h rectangle rotated by `angle` degrees. */
export function rotatedExtent(w: number, h: number, angle: number) {
  const c = Math.abs(Math.cos(rad(angle))), s = Math.abs(Math.sin(rad(angle)));
  return { w: w * c + h * s, h: w * s + h * c };
}

/** Scale (<= 1) that keeps a rotated w x h watermark inside `fraction` of the visible page. */
export function fitScale(w: number, h: number, angle: number, vw: number, vh: number, fraction = 0.92): number {
  const e = rotatedExtent(w, h, angle);
  return Math.min(1, (fraction * vw) / e.w, (fraction * vh) / e.h);
}

/**
 * Centres for repeating a watermark across the page on a lattice that follows the text direction (rows run along the text,
 * every other row shifted by half a step), like a classic diagonal "CONFIDENTIAL" pattern. Only tiles touching the page are kept,
 * nearest the middle first, up to `max`.
 */
export function tileCentres(vw: number, vh: number, w: number, h: number, angle: number, gapFactor = 0.6, max = 120): { x: number; y: number }[] {
  const e = rotatedExtent(w, h, angle);
  const along = w * (1 + gapFactor), across = h * (1 + gapFactor * 3.5);
  const c = Math.cos(rad(angle)), s = Math.sin(rad(angle));
  const reach = Math.hypot(vw, vh) / 2 + Math.hypot(w, h);
  const nI = Math.ceil(reach / along) + 1, nJ = Math.ceil(reach / across) + 1;
  const out: { x: number; y: number; d: number }[] = [];
  for (let j = -nJ; j <= nJ; j++) for (let i = -nI; i <= nI; i++) {
    const u = (i + (Math.abs(j) % 2 ? 0.5 : 0)) * along, v = j * across;
    const x = vw / 2 + u * c - v * s, y = vh / 2 + u * s + v * c;
    if (x + e.w / 2 > 0 && x - e.w / 2 < vw && y + e.h / 2 > 0 && y - e.h / 2 < vh) out.push({ x, y, d: Math.hypot(x - vw / 2, y - vh / 2) });
  }
  return out.sort((p, q) => p.d - q.d).slice(0, max).map(({ x, y }) => ({ x, y }));
}

export type NumberFormat = 'n' | 'page-n' | 'n-of-total' | 'page-n-of-total';
export const NUMBER_FORMATS: [NumberFormat, string][] = [['n', '1'], ['page-n', 'Page 1'], ['n-of-total', '1 / 10'], ['page-n-of-total', 'Page 1 of 10']];
export function pageNumberLabel(format: NumberFormat, n: number, total: number): string {
  switch (format) {
    case 'page-n': return `Page ${n}`;
    case 'n-of-total': return `${n} / ${total}`;
    case 'page-n-of-total': return `Page ${n} of ${total}`;
    default: return String(n);
  }
}

export type NumberPosition = 'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-center' | 'top-right' | 'top-left';
export const NUMBER_POSITIONS: [NumberPosition, string][] = [['bottom-center', 'Bottom centre'], ['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left'], ['top-center', 'Top centre'], ['top-right', 'Top right'], ['top-left', 'Top left']];
/** Baseline-left origin for a label of the given width, placed `margin` points from the edges. */
export function numberAnchor(pos: NumberPosition, vw: number, vh: number, textW: number, size: number, margin = 28): { x: number; y: number } {
  const [v, hz] = pos.split('-');
  const x = hz === 'left' ? margin : hz === 'right' ? vw - margin - textW : (vw - textW) / 2;
  const y = v === 'bottom' ? margin : vh - margin - size * 0.72;
  return { x, y };
}

export interface WatermarkOptions {
  image: PDFImage;
  /** Size in points at scale 1. */
  width: number; height: number;
  angle: number; opacity: number;
  layout: 'center' | 'top' | 'bottom' | 'tiled';
}
export interface NumberOptions {
  format: NumberFormat; start: number; size: number; position: NumberPosition;
  colour: [number, number, number]; skipFirst: boolean;
}
export interface StampOptions { pages: number[]; watermark?: WatermarkOptions; numbers?: NumberOptions }

export async function stampDocument(doc: PDFDocument, o: StampOptions): Promise<{ watermarked: number; numbered: number }> {
  const pages = doc.getPages();
  const total = pages.length;
  let watermarked = 0, numbered = 0;
  const sel = new Set(o.pages);
  const font = o.numbers ? await doc.embedFont(StandardFonts.Helvetica) : null;

  pages.forEach((page: PDFPage, i) => {
    const g = pageGeometry(page.getMediaBox(), page.getRotation().angle);
    const wm = o.watermark;
    if (wm && sel.has(i + 1)) {
      const k = wm.layout === 'tiled' ? Math.min(1, (0.9 * Math.min(g.vw, g.vh)) / Math.max(wm.width, wm.height)) : fitScale(wm.width, wm.height, wm.angle, g.vw, g.vh);
      const w = wm.width * k, hh = wm.height * k;
      const centres = wm.layout === 'tiled' ? tileCentres(g.vw, g.vh, w, hh, wm.angle)
        : [{ x: g.vw / 2, y: wm.layout === 'top' ? g.vh * 0.9 : wm.layout === 'bottom' ? g.vh * 0.1 : g.vh / 2 }];
      for (const c of centres) {
        const corner = cornerForCentre(c.x, c.y, w, hh, wm.angle);
        const raw = g.toRaw(corner.x, corner.y, wm.angle);
        page.drawImage(wm.image, { x: raw.x, y: raw.y, width: w, height: hh, rotate: degrees(raw.angle), opacity: wm.opacity });
      }
      watermarked++;
    }
    const nb = o.numbers;
    if (nb && font && !(nb.skipFirst && i === 0)) {
      const label = pageNumberLabel(nb.format, i + nb.start, total + nb.start - 1);
      const tw = font.widthOfTextAtSize(label, nb.size);
      const a = numberAnchor(nb.position, g.vw, g.vh, tw, nb.size);
      const raw = g.toRaw(a.x, a.y, 0);
      page.drawText(label, { x: raw.x, y: raw.y, size: nb.size, font, color: rgb(nb.colour[0], nb.colour[1], nb.colour[2]), rotate: degrees(raw.angle) });
      numbered++;
    }
  });
  return { watermarked, numbered };
}
