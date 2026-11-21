# ToolHaven Studio

One polished web app that brings every tool from the `alltools` site, plus a new video compressor, into a single, app-style workspace. All 24 tools run **entirely in the browser**: files are never uploaded.

| Category | Tools |
| --- | --- |
| PDF | **Read**, **Watermark & Page Numbers (new)**, **Scan to PDF**, **Page Organizer**, **Extract Text / OCR (new)**, Merge, Sign, Split, Compress, PDF to image, Image to PDF |
| Image | **QR Code Generator (new)**, **Passport & ID Photo (new)**, **Compress to Exact Size (new)**, Compress, Resize, Crop, Convert format, Image to Base64 |
| Video | Compress (quality preset or target size, resize, trim, MP4/WebM) |
| Calculators | BMI, Percentage, Age, Discount |

## App features

- **Start with a file**: drop or choose any PDF, image or video on the dashboard (or anywhere on the page) and the app shows what you can do with it. Pick one and the tool opens with your file already loaded.
- **PDF Reader**: smooth scrolling for long documents (only nearby pages are drawn), zoom and fit modes, pinch to zoom, rotate, search with highlighted matches, page thumbnails, night mode, selectable text, password-protected PDFs, and one-tap hand-off to sign, split, compress or convert the same file.
- **Scan to PDF**: photograph paper and get a clean, straight PDF. It finds the page edges, corrects the perspective, removes shadows and whitens the paper (or gives crisp black and white), with draggable corner handles, rotate/reorder/delete, page size, margin and quality options, and a ZIP of page images. Pure on-device maths (no OpenCV). On Android, "Take a photo" opens the system camera app, so the app needs no camera permission.
- **PDF Page Organizer**: thumbnails of every page; rotate, delete (restorable until saved), duplicate and add blank pages; drag to reorder with mouse, finger or keyboard; select all/none, reverse, undo; saves a new PDF and never touches the original.
- **Open with / Share (Android)**: ToolHaven shows up in other apps' "Open with" and Share menus for PDFs, images and videos (file manager, WhatsApp, Gmail...), and offers the right tools for the file. No copy is made and no permission is needed.
- **PDF Watermark & Page Numbers**: text watermark in any language (drawn as a picture so Urdu, Arabic or Chinese work), diagonal/straight/upright, centre, repeated or top/bottom, colour, size, opacity and page selection; page numbers in four styles and six positions with a custom start and skip-cover option; preview of the first stamped page. Geometry is done in the page's visible space and mapped back, so rotated pages and offset MediaBoxes come out right (unit tested). A watermark is a marking, not protection, and the tool says so.
- **QR Code Generator**: link or text (any language), Wi-Fi, contact card, email and phone codes; error correction levels, colours with a scan-safety warning, PNG at whole-pixel scale and SVG. Made with `qrcode-generator` (MIT); tests decode every code back with an independent reader (`jsqr`, dev only). Static codes only: nothing is stored or tracked.
- **Passport & ID Photo Maker**: crop a selfie to 35 × 45 mm, 2 × 2 in, 50 × 70 mm, 33 × 48 mm, 25 × 35 mm or a custom size at 300 DPI (the resolution is written into the JPG). Drag and zoom under a face guide; optional plain-background clean-up to white, blue or grey (a colour flood-fill from the picture's border, so it suits plain walls, and it warns if it removes almost everything); optional file size limit; print sheets on 4 × 6 in, 5 × 7 in, A4 or Letter as JPG or PDF with cutting lines. It sizes and tidies photos but does not check official photo rules.
- **Compress to Exact Size**: get photos and PDFs under a limit (20 KB to 2 MB or your own) for forms and job portals. A search finds the best quality that still fits (quality first, then dimensions; PDFs try a lossless clean-up before page images); files already small enough are left alone; if a limit is unreachable it says so and offers the smallest version.
- **Extract Text (OCR)**: copy text from photos, scans and scanned PDFs (English). Optional shadow clean-up first, editable text per page with a confidence score, copy / .txt download, and a **searchable PDF** (for a scanned PDF the original pages are kept and invisible text is layered on top). The engine (Tesseract in WebAssembly, about 10 MB) and the English model are bundled and served from the app itself: no CDN, no uploads.
- Plain-language task buttons ("Make a PDF smaller", "Shrink a video"), a thumb-friendly bottom bar on phones, and confirmation messages.

- Sidebar workspace with every tool grouped by category, and a responsive mobile drawer
- Dashboard with hero, quick actions, **favorites** and **recently used** tools
- Command palette (`Ctrl/⌘ K`, or `/`) with instant search and keyboard navigation
- Directory with category tabs and live filtering (`#/tools`, `#/pdf`, `#/image`, `#/calculator`, `#/favorites`)
- Per-tool view with **Tool / How to use / FAQ** tabs, related tools and a Save (favorite) button
- Light and dark themes (follows the system, remembered per browser)
- Each tool is its own code-split chunk, loaded only when opened

## Security

`public/_headers` ships a strict Content-Security-Policy (`script-src 'self'`, `connect-src 'self' blob: data:`, no framing, no plugins), HSTS, `nosniff`, a locked-down Permissions-Policy and COOP. The e2e server enforces the same headers, so every test runs under the real policy, and a test confirms inline scripts and off-origin requests are blocked. If you add analytics or ads, extend the policy deliberately.

## Android app

The same code ships as a native Android app via [Capacitor](https://capacitorjs.com) (`android/`). It declares **no permissions, not even `INTERNET`**, so Android itself keeps your files on the device. Downloads open the system share sheet (Save to Files, Drive, WhatsApp, ...). Build a debug APK with `npm run android:debug`; GitHub Actions also builds it on every push. Guides: [docs/ANDROID.md](docs/ANDROID.md) (building) and [docs/PLAY-STORE.md](docs/PLAY-STORE.md) (publishing on Google Play: signing key, privacy-policy page, store listing, graphics and declarations). `store/` holds the ready-made listing text, icon, feature graphic and screenshots.

## Branding, preview image and deploy settings

- `src/data/site.ts` holds the brand name, an optional contact email (shown on the Privacy page only when set) and the privacy-text date.
- `npm run og` regenerates the 1200x630 link-preview image (`SITE_NAME=Acme npm run og` to rebrand).
- Link-preview crawlers need an absolute image URL, so build with your real address: `SITE_URL=https://your-domain.com npm run build`. This makes `og:image`/`twitter:image` absolute and adds a canonical link and `og:url`. Without it the tags stay relative.
- The Privacy page (`#/privacy`) describes exactly what the app stores; a test fails if the app ever writes anything beyond the documented keys or sets a cookie.

## Commands

```bash
npm install
npm run dev        # copies pdf.js font data, then starts Vite
npm run build      # type-check + production build into dist/
npm run preview    # serve dist/
npm test           # 149 unit tests (calculators, page ranges, file validation, signature placement)
npm run test:e2e   # 80 real-browser tests (build first): every tool with real files, app shell, privacy, axe a11y
npm run ci         # unit tests, build, then e2e
```

Node 20+. GitHub Actions (`.github/workflows/ci.yml`) runs the unit tests, the build and the browser tests on every push and pull request. The e2e tests use the Chromium at `/opt/pw-browsers/chromium` (or set `CHROMIUM_PATH`). Deploy `dist/` to any static host (hash routing, so no rewrite rules are needed).

## Structure

```
src/main.ts           shell, hash router, theme
src/app/              views, command palette, icons, persisted store
src/data/tools.ts     tool content (copy, steps, FAQs)
src/scripts/tools/    one module per tool: mount(root)
src/lib/              pure, unit-tested logic
src/styles/           tools.css (design tokens + tool UI), app.css (app shell)
```

The Video Compressor uses the browser's WebCodecs engine through [Mediabunny](https://mediabunny.dev) (MPL-2.0): hardware-accelerated where available, no WebAssembly download, nothing uploaded. It needs Chrome/Edge, Safari 16.4+ or Firefox 130+ over HTTPS, and says so clearly when unsupported.

Tool logic and tool UI (other than the video tool) come from the `alltools` repo. The app shell is new.
