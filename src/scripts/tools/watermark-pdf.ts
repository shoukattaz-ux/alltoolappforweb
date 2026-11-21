import { h, dropzone, field, statusArea, withBusy, downloadBlob, makeCanvas, canvasToBlob, selectControl } from '../ui';
import { loadPdfLib, openPdfJs, renderPage, pdfErrorMessage } from '../pdf';
import { LIMITS } from '../../lib/files';
import { parsePageRanges } from '../../lib/pageRange';
import { formatBytes, safeBaseName } from '../../lib/format';
import { NUMBER_FORMATS, NUMBER_POSITIONS, stampDocument, type NumberFormat, type NumberPosition } from '../../lib/watermark';

const PRESETS = ['CONFIDENTIAL', 'DRAFT', 'COPY', 'SAMPLE', 'DO NOT COPY'];
const hexToRgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

/** Draws the text onto a transparent canvas and returns it as PNG: this supports every language the device can display (Urdu, Arabic, Chinese…). */
async function textToPng(text: string, colour: string, fontPx: number): Promise<{ bytes: Uint8Array; w: number; h: number }> {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const font = `700 ${fontPx}px system-ui, "Segoe UI", Roboto, "Noto Sans", Arial, sans-serif`;
  const probe = makeCanvas(10, 10).getContext('2d'); if (!probe) throw new Error('Your browser could not start its drawing surface.');
  probe.font = font;
  const widest = Math.max(...lines.map((l) => probe.measureText(l).width));
  const lineH = Math.round(fontPx * 1.25), pad = Math.round(fontPx * 0.2);
  const c = makeCanvas(Math.ceil(widest) + pad * 2, lineH * lines.length + pad * 2);
  const ctx = c.getContext('2d'); if (!ctx) throw new Error('Your browser could not start its drawing surface.');
  ctx.font = font; ctx.fillStyle = colour; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  lines.forEach((l, i) => ctx.fillText(l, c.width / 2, pad + lineH * i + lineH / 2));
  const blob = await canvasToBlob(c, 'image/png');
  const out = { bytes: new Uint8Array(await blob.arrayBuffer()), w: c.width, h: c.height };
  c.width = c.height = 0; return out;
}

export function mount(root: HTMLElement) {
  let file: File | null = null, pageCount = 0, result: Blob | null = null, resultName = '';
  const status = statusArea();
  const info = h('p', { class: 'muted', hidden: true });
  const form = h('div', { hidden: true });

  /* Watermark */
  const wmOn = h('input', { type: 'checkbox', checked: true });
  const wmText = h('textarea', { rows: 2, maxlength: 120, spellcheck: 'false' }); wmText.value = 'CONFIDENTIAL';
  const presetBtns = PRESETS.map((t) => h('button', { type: 'button', class: 'size-chip', onclick: () => { wmText.value = t; } }, t));
  const wmColour = h('input', { type: 'color', value: '#c62828' });
  const wmSize = h('input', { type: 'range', min: 12, max: 200, step: 1, value: 64, 'aria-label': 'Text size' }); const wmSizeOut = h('output', { text: '64 pt' });
  const wmOpacity = h('input', { type: 'range', min: 5, max: 100, step: 1, value: 25, 'aria-label': 'Opacity' }); const wmOpacityOut = h('output', { text: '25%' });
  wmSize.addEventListener('input', () => { wmSizeOut.textContent = `${wmSize.value} pt`; });
  wmOpacity.addEventListener('input', () => { wmOpacityOut.textContent = `${wmOpacity.value}%`; });
  const wmAngle = selectControl([['45', 'Diagonal'], ['0', 'Straight across'], ['90', 'Upright (vertical)']], '45');
  const wmLayout = selectControl([['center', 'Centre of the page'], ['tiled', 'Repeated over the page'], ['top', 'Near the top'], ['bottom', 'Near the bottom']], 'center');
  const wmPages = selectControl([['all', 'All pages'], ['range', 'Only some pages…']], 'all');
  const wmRange = h('input', { type: 'text', placeholder: 'e.g. 1-3, 5, 8-', autocomplete: 'off', spellcheck: 'false' });
  const wmRangeField = field('Pages', wmRange, 'Use commas and dashes. “8-” means page 8 to the end.'); wmRangeField.hidden = true;
  wmPages.addEventListener('change', () => { wmRangeField.hidden = wmPages.value !== 'range'; });
  const wmBox = h('div', { class: 'qr-panel' },
    field('Watermark text', wmText, 'Any language works. Press Enter for a second line.'), h('div', { class: 'size-chips', role: 'group', 'aria-label': 'Quick texts' }, ...presetBtns),
    h('div', { class: 'row' }, field('Colour', wmColour), field('Angle', wmAngle)),
    h('div', { class: 'field' }, h('div', { class: 'range-out' }, h('span', { class: 'label', text: 'Text size' }), wmSizeOut), wmSize),
    h('div', { class: 'field' }, h('div', { class: 'range-out' }, h('span', { class: 'label', text: 'Opacity' }), wmOpacityOut), wmOpacity),
    h('div', { class: 'row' }, field('Placement', wmLayout), field('Apply to', wmPages)), wmRangeField);

  /* Page numbers */
  const pnOn = h('input', { type: 'checkbox' });
  const pnFormat = selectControl(NUMBER_FORMATS.map(([v, l]) => [v, l] as [string, string]), 'page-n-of-total');
  const pnPos = selectControl(NUMBER_POSITIONS.map(([v, l]) => [v, l] as [string, string]), 'bottom-center');
  const pnStart = h('input', { type: 'number', min: 0, max: 9999, step: 1, value: 1, inputmode: 'numeric' });
  const pnSize = selectControl([['9', 'Small (9 pt)'], ['11', 'Medium (11 pt)'], ['14', 'Large (14 pt)']], '11');
  const pnSkip = h('input', { type: 'checkbox' });
  const pnBox = h('div', { class: 'qr-panel', hidden: true },
    h('div', { class: 'row' }, field('Style', pnFormat), field('Position', pnPos)),
    h('div', { class: 'row' }, field('Start numbering at', pnStart), field('Size', pnSize)),
    h('label', { class: 'checkline' }, pnSkip, ' Leave the first page without a number (cover page)'));

  wmOn.addEventListener('change', () => { wmBox.hidden = !wmOn.checked; });
  pnOn.addEventListener('change', () => { pnBox.hidden = !pnOn.checked; });

  const btn = h('button', { type: 'button', class: 'btn btn-primary' }, 'Apply to PDF');
  const previewCanvas = h('canvas', { role: 'img', 'aria-label': 'Preview of the first changed page' });
  const previewCap = h('p', { class: 'hint', 'aria-live': 'polite' });
  const dlBtn = h('button', { type: 'button', class: 'btn btn-primary' }, 'Download PDF');
  const resultBox = h('div', { class: 'wm-result', hidden: true }, h('div', { class: 'qr-card' }, previewCanvas), previewCap, h('div', { class: 'actions' }, dlBtn));

  form.append(
    h('label', { class: 'checkline checkline-head' }, wmOn, ' Add a text watermark'), wmBox,
    h('label', { class: 'checkline checkline-head' }, pnOn, ' Add page numbers'), pnBox,
    h('div', { class: 'actions' }, btn));

  const dz = dropzone({
    kinds: ['pdf'], multiple: false, maxBytes: LIMITS.pdfBytes,
    onErrors: (e) => { status.clear(); if (e.length) status.show('error', e.length === 1 ? e[0] : ['Problems with your file:', ...e]); },
    onFiles: async ([v]) => {
      try {
        const doc = await loadPdfLib(v.file);
        file = v.file; pageCount = doc.getPageCount(); result = null; resultBox.hidden = true; status.clear();
        info.hidden = false; form.hidden = false;
        info.textContent = `${file.name} · ${pageCount} page${pageCount === 1 ? '' : 's'} · ${formatBytes(file.size)}`;
        wmRange.value = pageCount > 1 ? `1-${pageCount}` : '1';
      } catch (e) { file = null; info.hidden = true; form.hidden = true; resultBox.hidden = true; status.set('error', pdfErrorMessage(e, `"${v.file.name.slice(0, 50)}"`)); }
    },
  });

  async function preview(blob: Blob, pageNo: number) {
    const doc = await openPdfJs(blob);
    try {
      const probe = await doc.getPage(pageNo); const vp = probe.getViewport({ scale: 1 });
      const r = await renderPage(doc, pageNo, Math.min(2.5, 720 / vp.width), '#ffffff');
      previewCanvas.width = r.canvas.width; previewCanvas.height = r.canvas.height;
      previewCanvas.getContext('2d')?.drawImage(r.canvas, 0, 0); r.canvas.width = r.canvas.height = 0;
    } finally { await doc.destroy(); }
  }

  btn.addEventListener('click', () => withBusy(btn, 'Working…', async () => {
    status.clear(); resultBox.hidden = true; result = null;
    if (!file) return;
    if (!wmOn.checked && !pnOn.checked) { status.show('error', 'Turn on a watermark, page numbers, or both.'); return; }
    try {
      let pages: number[] = [];
      if (wmOn.checked) {
        if (!wmText.value.trim()) { status.show('error', 'Type the watermark text, or turn the watermark off.'); return; }
        pages = wmPages.value === 'all' ? Array.from({ length: pageCount }, (_, i) => i + 1) : parsePageRanges(wmRange.value, pageCount).pages;
      }
      const start = Math.round(Number(pnStart.value));
      if (pnOn.checked && (!Number.isFinite(start) || start < 0 || start > 9999)) { status.show('error', 'Start numbering at a number from 0 to 9999.'); return; }
      const doc = await loadPdfLib(file);
      let watermark;
      if (wmOn.checked) {
        const pt = Number(wmSize.value), px = Math.min(800, Math.max(96, pt * 3));
        const png = await textToPng(wmText.value, wmColour.value, px);
        const k = pt / px;
        watermark = { image: await doc.embedPng(png.bytes), width: png.w * k, height: png.h * k, angle: Number(wmAngle.value), opacity: Number(wmOpacity.value) / 100, layout: wmLayout.value as 'center' | 'tiled' | 'top' | 'bottom' };
      }
      const numbers = pnOn.checked ? { format: pnFormat.value as NumberFormat, start, size: Number(pnSize.value), position: pnPos.value as NumberPosition, colour: [0.2, 0.2, 0.2] as [number, number, number], skipFirst: pnSkip.checked } : undefined;
      const done = await stampDocument(doc, { pages, watermark, numbers });
      const blob = new Blob([(await doc.save()) as BlobPart], { type: 'application/pdf' });
      const base = safeBaseName(file.name, 'document');
      resultName = `${base}-${watermark && numbers ? 'stamped' : watermark ? 'watermarked' : 'numbered'}.pdf`; result = blob;
      const first = Math.min(...[...(done.watermarked ? pages : []), ...(done.numbered ? [numbers?.skipFirst ? 2 : 1] : [])].filter((n) => n >= 1 && n <= pageCount));
      await preview(blob, Number.isFinite(first) ? first : 1);
      const parts = [done.watermarked ? `watermark on ${done.watermarked} page${done.watermarked === 1 ? '' : 's'}` : '', done.numbered ? `numbers on ${done.numbered} page${done.numbered === 1 ? '' : 's'}` : ''].filter(Boolean);
      previewCap.textContent = `Preview of page ${Number.isFinite(first) ? first : 1}. Added ${parts.join(' and ')} (${formatBytes(blob.size)}).`;
      resultBox.hidden = false; resultBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch (e) { status.show('error', e instanceof Error && !/PDF|password/i.test(e.message) ? e.message : pdfErrorMessage(e)); }
  }));
  dlBtn.addEventListener('click', () => { if (result) { downloadBlob(result, resultName); status.set('success', `Saved ${resultName}. Your original file is unchanged.`); } });

  root.append(dz.el, info, status.el, form, resultBox);
}
