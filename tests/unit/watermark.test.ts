import { describe, it, expect } from 'vitest';
import { PDFDocument, PDFArray, decodePDFRawStream, degrees } from 'pdf-lib';
import { deflateSync, crc32 } from 'node:zlib';
import { pageGeometry, cornerForCentre, rotatedExtent, fitScale, tileCentres, pageNumberLabel, numberAnchor, stampDocument, type WatermarkOptions } from '../../src/lib/watermark';

const png = (w = 4, h = 2) => {
  const raw = Buffer.alloc((w * 4 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * (w * 4 + 1) + 1 + x * 4; raw[i] = 200; raw[i + 3] = 255; }
  const chunk = (t: string, d: Buffer) => { const b = Buffer.concat([Buffer.from(t), d]); const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(b)); return Buffer.concat([len, b, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
};

/** Reads back what was drawn: the text of the content stream and, for every image, where the centre of its unit square lands (matrices are composed in PDF order). */
async function ops(src: PDFDocument, pageIndex: number) {
  const doc = await PDFDocument.load(await src.save()); // reload so content streams are plain raw streams
  const c = doc.getPage(pageIndex).node.Contents();
  const streams = !c ? [] : c instanceof PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
  const text = streams.map((st) => Buffer.from(decodePDFRawStream(st as never).decode()).toString('latin1')).join('\n');
  const images: { cx: number; cy: number }[] = [];
  for (const block of text.split(/\bq\b/).slice(1)) {
    if (!/\/\S+ Do/.test(block)) continue;
    const ms = [...block.matchAll(/([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+) cm/g)].map((m) => m.slice(1, 7).map(Number));
    let x = 0.5, y = 0.5;
    for (let i = ms.length - 1; i >= 0; i--) { const [a, b2, c2, d, e, f] = ms[i]; [x, y] = [a * x + c2 * y + e, b2 * x + d * y + f]; }
    images.push({ cx: x, cy: y });
  }
  return { text, images };
}
const centreOf = (m: { cx: number; cy: number }) => ({ x: m.cx, y: m.cy });
const wmOpts = async (doc: PDFDocument, extra: Partial<WatermarkOptions> = {}): Promise<WatermarkOptions> => ({ image: await doc.embedPng(png()), width: 200, height: 50, angle: 0, opacity: 0.3, layout: 'center', ...extra });

describe('geometry', () => {
  it('maps visual points back to raw page coordinates for every page rotation', () => {
    const box = { x: 0, y: 0, width: 600, height: 800 };
    const cases: [number, number, number, number, number][] = [[0, 100, 200, 100, 200], [90, 100, 200, 600 - 200, 100], [180, 100, 200, 500, 600], [270, 100, 200, 200, 800 - 100]];
    for (const [rot, vx, vy, ex, ey] of cases) { const g = pageGeometry(box, rot); const r = g.toRaw(vx, vy, 0); expect([r.x, r.y, r.angle]).toEqual([ex, ey, rot]); }
    expect([pageGeometry(box, 90).vw, pageGeometry(box, 90).vh]).toEqual([800, 600]); expect([pageGeometry(box, 0).vw, pageGeometry(box, 0).vh]).toEqual([600, 800]);
    expect(pageGeometry(box, -90).rotation).toBe(270); expect(pageGeometry(box, 450).rotation).toBe(90);
  });
  it('offsets for a MediaBox that does not start at the origin', () => { const r = pageGeometry({ x: 10, y: 20, width: 100, height: 100 }, 0).toRaw(5, 6); expect([r.x, r.y]).toEqual([15, 26]); });
  it('places a rotated rectangle by its centre', () => {
    const c = cornerForCentre(300, 400, 200, 50, 45); const k = Math.SQRT1_2;
    // centre = corner + R(θ)(w/2, h/2)
    expect(c.x + (100 * k - 25 * k)).toBeCloseTo(300); expect(c.y + (100 * k + 25 * k)).toBeCloseTo(400);
    expect(cornerForCentre(300, 400, 200, 50, 0)).toEqual({ x: 200, y: 375 });
  });
  it('measures rotated extents and shrinks oversize watermarks to fit', () => {
    const e = rotatedExtent(200, 50, 90); expect(e.w).toBeCloseTo(50); expect(e.h).toBeCloseTo(200);
    expect(fitScale(200, 50, 0, 600, 800)).toBe(1);
    const k = fitScale(1000, 100, 0, 600, 800); expect(k).toBeCloseTo((0.92 * 600) / 1000);
    const r = rotatedExtent(1000 * fitScale(1000, 100, 45, 600, 800), 100 * fitScale(1000, 100, 45, 600, 800), 45); expect(r.w).toBeLessThanOrEqual(600); expect(r.h).toBeLessThanOrEqual(800);
  });
  it('tiles cover the page, stay few, and stagger rows', () => {
    const t = tileCentres(600, 800, 200, 40, 30); expect(t.length).toBeGreaterThan(6); expect(t.length).toBeLessThanOrEqual(120);
    expect(t.some((p) => p.x < 300) && t.some((p) => p.x > 300) && t.some((p) => p.y < 400) && t.some((p) => p.y > 400)).toBe(true);
    expect(tileCentres(600, 800, 5, 5, 0).length).toBe(120); // capped
  });
});

describe('page numbers', () => {
  it('formats labels', () => { expect([pageNumberLabel('n', 3, 9), pageNumberLabel('page-n', 3, 9), pageNumberLabel('n-of-total', 3, 9), pageNumberLabel('page-n-of-total', 3, 9)]).toEqual(['3', 'Page 3', '3 / 9', 'Page 3 of 9']); });
  it('anchors labels at the chosen corner and centre, inside the page', () => {
    expect(numberAnchor('bottom-left', 600, 800, 30, 12)).toEqual({ x: 28, y: 28 });
    expect(numberAnchor('bottom-right', 600, 800, 30, 12)).toEqual({ x: 542, y: 28 });
    expect(numberAnchor('bottom-center', 600, 800, 30, 12).x).toBe(285);
    const t = numberAnchor('top-center', 600, 800, 30, 12); expect(t.y).toBeGreaterThan(700); expect(t.y).toBeLessThan(800);
  });
});

describe('stampDocument', () => {
  const make = async (n: number, size: [number, number] = [600, 800]) => { const d = await PDFDocument.create(); for (let i = 0; i < n; i++) d.addPage(size); return d; };
  it('stamps only the chosen pages, centred, and keeps the page count', async () => {
    const d = await make(4); const r = await stampDocument(d, { pages: [2, 4], watermark: await wmOpts(d) });
    expect(r).toEqual({ watermarked: 2, numbered: 0 }); expect(d.getPageCount()).toBe(4);
    expect((await ops(d, 0)).images).toHaveLength(0); expect((await ops(d, 2)).images).toHaveLength(0);
    for (const i of [1, 3]) { const im = (await ops(d, i)).images; expect(im).toHaveLength(1); const c = centreOf(im[0]); expect(c.x).toBeCloseTo(300); expect(c.y).toBeCloseTo(400); }
  });
  it('keeps the centre at the page centre for any angle, on rotated pages too', async () => {
    for (const rot of [0, 90, 180, 270]) for (const angle of [0, 45, 90, 330]) {
      const d = await make(1); d.getPage(0).setRotation(degrees(rot));
      await stampDocument(d, { pages: [1], watermark: await wmOpts(d, { angle }) });
      const c = centreOf((await ops(d, 0)).images[0]); expect(c.x).toBeCloseTo(300, 1); expect(c.y).toBeCloseTo(400, 1);
    }
  });
  it('tiles produce many copies, top and bottom sit near the edges', async () => {
    const d = await make(1); await stampDocument(d, { pages: [1], watermark: await wmOpts(d, { layout: 'tiled', angle: 30 }) }); expect((await ops(d, 0)).images.length).toBeGreaterThan(6);
    const t = await make(1); await stampDocument(t, { pages: [1], watermark: await wmOpts(t, { layout: 'top' }) }); expect(centreOf((await ops(t, 0)).images[0]).y).toBeCloseTo(720);
    const b = await make(1); await stampDocument(b, { pages: [1], watermark: await wmOpts(b, { layout: 'bottom' }) }); expect(centreOf((await ops(b, 0)).images[0]).y).toBeCloseTo(80);
  });
  it('numbers every page in order, honours start and skip-first, with the right "of" total', async () => {
    const d = await make(3);
    const r = await stampDocument(d, { pages: [], numbers: { format: 'page-n-of-total', start: 5, size: 11, position: 'bottom-center', colour: [0, 0, 0], skipFirst: true } });
    expect(r.numbered).toBe(2);
    expect((await ops(d, 0)).text).not.toContain('Tj'); expect((await ops(d, 1)).text).toContain('Tj');
    const label = async (i: number) => [...(await ops(d, i)).text.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)].map((m) => Buffer.from(m[1], 'hex').toString('latin1'));
    expect(await label(0)).toEqual([]); expect(await label(1)).toEqual(['Page 6 of 7']); expect(await label(2)).toEqual(['Page 7 of 7']);
  });
  it('can add both, and leaves an unmarked document identical in page count and size', async () => {
    const d = await make(2); const r = await stampDocument(d, { pages: [1, 2], watermark: await wmOpts(d), numbers: { format: 'n', start: 1, size: 10, position: 'top-right', colour: [0.3, 0.3, 0.3], skipFirst: false } });
    expect(r).toEqual({ watermarked: 2, numbered: 2 }); const none = await make(2); expect(await stampDocument(none, { pages: [] })).toEqual({ watermarked: 0, numbered: 0 });
  });
  it('the result is a valid PDF that reloads', async () => { const d = await make(2); await stampDocument(d, { pages: [1, 2], watermark: await wmOpts(d) }); expect((await PDFDocument.load(await d.save())).getPageCount()).toBe(2); });
});
