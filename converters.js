/* 萬轉通 ConvertBridge HK — 轉換引擎（本機優先，唔上傳用戶檔案）MIT
   逐工具標明引擎：local=本機完成 / download=首次下載引擎 / desktop=桌面增強 */
(function (global) {
  'use strict';
  const P = global.CBPure;
  const MAX_FILE = 300 * 1024 * 1024;      // 單檔上限 300MB（瀏覽器記憶體）
  const MAX_PAGES = 500;
  const MAX_PIXELS = 80 * 1000 * 1000;
  const MAX_ZIP_ENTRIES = 2000;
  const MAX_ZIP_TOTAL = 500 * 1024 * 1024;
  const MAX_TOTAL = 600 * 1024 * 1024;     // 成批檔案總量上限
  const MAX_CONTAINER_TOTAL = 500 * 1024 * 1024; // Office/EPUB 容器解壓總量上限
  const MAX_CANVAS_PIXELS = 40 * 1000 * 1000;
  const SRI = {
    'https://cdn.jsdelivr.net/npm/@neslinesli93/qpdf-wasm@0.3.1/dist/qpdf.js':
      'sha384-viHHfnvZlwDzjAQCrTUX3UR1zDr3OW9ItyLOqwH2wTHYHXWK8NdKi5LFp++BT8NL',
    'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js':
      'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F',
    'https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/umd/ffmpeg.js':
      'sha384-HJcOheArWWImG8iIDY0pbuK4nyRXZYGkzfaCq+ghw2CcjBlDShKWGpC9sTL42Lcu',
    'https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/umd/index.js':
      'sha384-77TSno5UBOIFbP0dHjJN2umKfrf22jDQ8tKw2BfJqKvoJfUsWnmtW6a5LlkDVdNu'
  };

  const loaded = {};
  function loadScript(src) {
    if (loaded[src]) return loaded[src];
    loaded[src] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      if (SRI[src]) { s.integrity = SRI[src]; s.crossOrigin = 'anonymous'; }
      s.onload = resolve;
      s.onerror = () => reject(new Error('引擎載入失敗：' + src));
      document.head.appendChild(s);
    });
    return loaded[src];
  }
  const V = 'vendor/';
  const lib = {
    pdfLib: () => loadScript(V + 'pdf-lib.min.js').then(() => global.PDFLib),
    jszip: () => loadScript(V + 'jszip.min.js').then(() => global.JSZip),
    mammoth: () => loadScript(V + 'mammoth.browser.min.js').then(() => global.mammoth),
    docx: () => loadScript(V + 'docx.umd.js').then(() => global.docx),
    xlsx: () => loadScript(V + 'xlsx.full.min.js').then(() => global.XLSX),
    pptx: () => loadScript(V + 'pptxgen.bundle.js').then(() => global.PptxGenJS),
    marked: () => loadScript(V + 'marked.umd.js').then(() => global.marked),
    turndown: () => loadScript(V + 'turndown.js').then(() => global.TurndownService),
    jspdf: () => loadScript(V + 'jspdf.umd.min.js').then(() => global.jspdf.jsPDF),
    svg2pdf: () => lib.jspdf().then(() => loadScript(V + 'svg2pdf.umd.min.js')),
    html2canvas: () => loadScript(V + 'html2canvas.min.js').then(() => global.html2canvas),
    heic: () => loadScript(V + 'heic2any.min.js').then(() => global.heic2any),
    utif: () => loadScript(V + 'UTIF.js').then(() => global.UTIF),
    yaml: () => loadScript(V + 'js-yaml.min.js').then(() => global.jsyaml),
    purify: () => loadScript(V + 'purify.min.js').then(() => global.DOMPurify),
    opencc: () => loadScript(V + 'opencc-full.js').then(() => global.OpenCC),
    pdfjs: async () => {
      if (!loaded.pdfjs) {
        loaded.pdfjs = import('./vendor/pdf.min.mjs').then(m => {
          m.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.mjs';
          return m;
        });
      }
      return loaded.pdfjs;
    }
  };

  function checkFile(file) {
    if (file.size > MAX_FILE) throw new Error('檔案太大（' + P.fmtBytes(file.size) + '），瀏覽器版上限 300MB，請用桌面增強版處理。');
    if (/\.(docm|xlsm|pptm)$/i.test(file.name)) {
      // 宏文件：只讀內容，唔執行宏
      console.warn('宏文件：只抽取內容，唔會執行宏。');
    }
  }
  function out(name, blob, note) { return { name: P.sanitizeName(name), blob, note: note || '' }; }
  function textBlob(text, type) { return new Blob([text], { type: (type || 'text/plain') + ';charset=utf-8' }); }
  async function fileBytes(file) { checkFile(file); return new Uint8Array(await file.arrayBuffer()); }
  async function fileText(file, encoding) {
    const bytes = await fileBytes(file);
    return P.decodeText(bytes, encoding || 'auto');
  }
  // ZIP 容器（Office/EPUB）解壓前用宣告大小預檢，防壓縮炸彈
  function checkZipContainer(zip) {
    const entries = Object.values(zip.files).filter(e => !e.dir);
    if (entries.length > MAX_ZIP_ENTRIES) throw new Error('檔案入面項目太多，已拒絕處理');
    let total = 0;
    entries.forEach(e => {
      const declared = e._data && e._data.uncompressedSize;
      if (typeof declared === 'number') total += declared;
    });
    if (total > MAX_CONTAINER_TOTAL) {
      throw new Error('檔案解壓後太大（可能係壓縮炸彈），已拒絕處理');
    }
    return entries;
  }
  async function loadZipContainer(file) {
    const JSZip = await lib.jszip();
    const zip = await JSZip.loadAsync(await fileBytes(file));
    checkZipContainer(zip);
    return zip;
  }
  function uniquePath(path, used) {
    if (!used[path]) { used[path] = 1; return path; }
    used[path]++;
    const slash = path.lastIndexOf('/');
    const dir = slash >= 0 ? path.slice(0, slash + 1) : '';
    const base = slash >= 0 ? path.slice(slash + 1) : path;
    const ext = P.extOf(base);
    const stem = ext ? base.slice(0, -(ext.length + 1)) : base;
    return dir + stem + '-' + used[path] + (ext ? '.' + ext : '');
  }

  /* ---------- 圖片 ---------- */
  let lastDecodeNote = '';
  async function decodeImage(file) {
    lastDecodeNote = '';
    const ext = P.extOf(file.name);
    if (ext === 'heic' || ext === 'heif') {
      const heic2any = await lib.heic();
      const blob = await heic2any({ blob: file, toType: 'image/png' });
      if (Array.isArray(blob) && blob.length > 1) lastDecodeNote = 'HEIC 只取第一張相';
      return bitmapFromBlob(Array.isArray(blob) ? blob[0] : blob);
    }
    if (ext === 'tif' || ext === 'tiff') {
      const UTIF = await lib.utif();
      const buf = await file.arrayBuffer();
      const ifds = UTIF.decode(buf);
      if (!ifds.length) throw new Error('TIFF 解碼失敗');
      if (ifds.length > 1) lastDecodeNote = 'TIFF 共 ' + ifds.length + ' 頁，只取第一頁（多頁請用桌面增強版）';
      UTIF.decodeImage(buf, ifds[0]);
      const rgba = UTIF.toRGBA8(ifds[0]);
      const w = ifds[0].width, h = ifds[0].height;
      checkPixels(w, h);
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
      return canvas;
    }
    if (ext === 'svg') {
      const text = await file.text();
      return svgToCanvas(text, 2048);
    }
    if (ext === 'gif') lastDecodeNote = 'GIF 只取第一幀';
    return bitmapFromBlob(file);
  }
  function checkPixels(w, h) {
    if (w * h > MAX_PIXELS) throw new Error('圖片像素太大（' + w + '×' + h + '），請先縮小或用桌面增強版。');
  }
  async function bitmapFromBlob(blob) {
    const bmp = await createImageBitmap(blob);
    checkPixels(bmp.width, bmp.height);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width; canvas.height = bmp.height;
    canvas.getContext('2d').drawImage(bmp, 0, 0);
    if (bmp.close) bmp.close();
    return canvas;
  }
  async function svgToCanvas(svgText, maxSize) {
    const purify = await lib.purify();
    const clean = purify.sanitize(svgText, { USE_PROFILES: { svg: true, svgFilters: true } });
    const blob = new Blob([clean], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      let w = img.naturalWidth || 1024, h = img.naturalHeight || 1024;
      const scale = Math.min(1, (maxSize || 4096) / Math.max(w, h));
      if (Math.max(w, h) < 512) { const s2 = 1024 / Math.max(w, h); w = Math.round(w * s2); h = Math.round(h * s2); }
      else { w = Math.round(w * scale); h = Math.round(h * scale); }
      checkPixels(w, h);
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      return canvas;
    } finally { URL.revokeObjectURL(url); }
  }
  function applyImageEdits(canvas, opts) {
    opts = opts || {};
    let c = canvas;
    if (opts.cropPercent && opts.cropPercent > 0 && opts.cropPercent < 50) {
      const mx = Math.round(c.width * opts.cropPercent / 100);
      const my = Math.round(c.height * opts.cropPercent / 100);
      const n = document.createElement('canvas');
      n.width = c.width - mx * 2; n.height = c.height - my * 2;
      n.getContext('2d').drawImage(c, mx, my, n.width, n.height, 0, 0, n.width, n.height);
      c = n;
    }
    if (opts.rotate) {
      const deg = ((opts.rotate % 360) + 360) % 360;
      if (deg) {
        const swap = deg === 90 || deg === 270;
        const n = document.createElement('canvas');
        n.width = swap ? c.height : c.width;
        n.height = swap ? c.width : c.height;
        const ctx = n.getContext('2d');
        ctx.translate(n.width / 2, n.height / 2);
        ctx.rotate(deg * Math.PI / 180);
        ctx.drawImage(c, -c.width / 2, -c.height / 2);
        c = n;
      }
    }
    const maxW = opts.maxWidth ? +opts.maxWidth : 0;
    const scalePct = opts.scalePercent ? +opts.scalePercent : 100;
    let targetW = c.width;
    if (maxW && c.width > maxW) targetW = maxW;
    if (scalePct !== 100) targetW = Math.round(targetW * scalePct / 100);
    if (targetW !== c.width && targetW > 0) {
      const n = document.createElement('canvas');
      n.width = targetW;
      n.height = Math.max(1, Math.round(c.height * targetW / c.width));
      const ctx = n.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(c, 0, 0, n.width, n.height);
      c = n;
    }
    if (opts.watermark) {
      const ctx = c.getContext('2d');
      const fs = Math.max(16, Math.round(c.width / 18));
      ctx.font = 'bold ' + fs + 'px sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.textAlign = 'right';
      ctx.strokeText(opts.watermark, c.width - fs / 2, c.height - fs / 2);
      ctx.fillText(opts.watermark, c.width - fs / 2, c.height - fs / 2);
    }
    return c;
  }
  const IMG_MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', gif: 'image/gif' };
  function canvasBlob(canvas, ext, quality) {
    return new Promise((resolve, reject) => {
      let c = canvas;
      if (ext === 'jpg' || ext === 'jpeg' || ext === 'bmp') {
        const n = document.createElement('canvas');
        n.width = c.width; n.height = c.height;
        const ctx = n.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, n.width, n.height);
        ctx.drawImage(c, 0, 0);
        c = n;
      }
      c.toBlob(b => {
        if (!b) return reject(new Error('呢個瀏覽器唔支援輸出 ' + ext.toUpperCase() + '，請轉 PNG/WebP 或用桌面增強版。'));
        if (IMG_MIME[ext] && b.type !== IMG_MIME[ext] && ext !== 'bmp') {
          return reject(new Error('呢個瀏覽器唔支援輸出 ' + ext.toUpperCase() + '（實際輸出 ' + b.type + '），請轉 PNG/WebP。'));
        }
        resolve(b);
      }, IMG_MIME[ext] || 'image/png', quality);
    });
  }
  async function imageConvert(file, toExt, opts) {
    checkFile(file);
    let canvas = await decodeImage(file);
    canvas = applyImageEdits(canvas, opts);
    const q = opts && opts.quality ? +opts.quality / 100 : 0.9;
    if (toExt === 'ico') {
      const size = Math.min(256, Math.max(canvas.width, canvas.height));
      const n = document.createElement('canvas');
      n.width = size; n.height = size;
      n.getContext('2d').drawImage(canvas, 0, 0, size, size);
      const png = new Uint8Array(await (await canvasBlob(n, 'png')).arrayBuffer());
      return out(P.baseOf(file.name) + '.ico',
        new Blob([P.icoFromPng(png, size, size)], { type: 'image/x-icon' }));
    }
    const blob = await canvasBlob(canvas, toExt, q);
    return out(P.baseOf(file.name) + '.' + toExt, blob,
      canvas.width + '×' + canvas.height + '，已移除 EXIF' +
      (lastDecodeNote ? '；' + lastDecodeNote : ''));
  }
  async function imagesToPdf(files, opts) {
    const PDFLib = await lib.pdfLib();
    const pdf = await PDFLib.PDFDocument.create();
    for (const file of files) {
      checkFile(file);
      let canvas = await decodeImage(file);
      canvas = applyImageEdits(canvas, opts);
      const q = opts && opts.quality ? +opts.quality / 100 : 0.92;
      const jpg = new Uint8Array(await (await canvasBlob(canvas, 'jpg', q)).arrayBuffer());
      const img = await pdf.embedJpg(jpg);
      const pageW = 595.28, pageH = 841.89; // A4
      const scale = Math.min((pageW - 56) / img.width, (pageH - 56) / img.height, 1);
      const w = img.width * scale, h = img.height * scale;
      const page = pdf.addPage([pageW, pageH]);
      page.drawImage(img, { x: (pageW - w) / 2, y: (pageH - h) / 2, width: w, height: h });
    }
    const bytes = await pdf.save();
    const name = files.length === 1 ? P.baseOf(files[0].name) + '.pdf' : 'images-merged.pdf';
    return out(name, new Blob([bytes], { type: 'application/pdf' }), files.length + ' 張圖片');
  }

  /* ---------- PDF ---------- */
  async function loadPdfLibDoc(file) {
    const PDFLib = await lib.pdfLib();
    const bytes = await fileBytes(file);
    try {
      return { PDFLib, doc: await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: false }) };
    } catch (e) {
      if (/encrypt/i.test(e.message)) throw new Error('PDF 有密碼保護，請先用「PDF 解除密碼」（輸入你有權使用嘅密碼）再處理。');
      throw new Error('PDF 開唔到：' + e.message);
    }
  }
  async function pdfMerge(files) {
    const PDFLib = await lib.pdfLib();
    const outDoc = await PDFLib.PDFDocument.create();
    let pages = 0;
    for (const f of files) {
      const { doc } = await loadPdfLibDoc(f);
      const copied = await outDoc.copyPages(doc, doc.getPageIndices());
      copied.forEach(p => outDoc.addPage(p));
      pages += copied.length;
      if (pages > MAX_PAGES) throw new Error('總頁數超過 ' + MAX_PAGES + ' 頁上限，請分批或用桌面增強版。');
    }
    return out('merged.pdf', new Blob([await outDoc.save()], { type: 'application/pdf' }),
      files.length + ' 個檔案，共 ' + pages + ' 頁');
  }
  async function pdfSplit(file, opts) {
    const { PDFLib, doc } = await loadPdfLibDoc(file);
    const total = doc.getPageCount();
    if (total > MAX_PAGES) throw new Error('頁數超過上限');
    const mode = (opts && opts.splitMode) || 'each';
    const results = [];
    if (mode === 'range') {
      const idx = P.parsePageRange(opts.pageRange, total);
      if (!idx.length) throw new Error('頁面範圍無效');
      const nd = await PDFLib.PDFDocument.create();
      (await nd.copyPages(doc, idx)).forEach(p => nd.addPage(p));
      results.push(out(P.baseOf(file.name) + '-pages.pdf',
        new Blob([await nd.save()], { type: 'application/pdf' }), idx.length + ' 頁'));
    } else {
      for (let i = 0; i < total; i++) {
        const nd = await PDFLib.PDFDocument.create();
        (await nd.copyPages(doc, [i])).forEach(p => nd.addPage(p));
        results.push(out(P.baseOf(file.name) + '-p' + (i + 1) + '.pdf',
          new Blob([await nd.save()], { type: 'application/pdf' })));
      }
    }
    return results;
  }
  async function pdfPageOps(file, op, opts) {
    const { PDFLib, doc } = await loadPdfLibDoc(file);
    const total = doc.getPageCount();
    const idx = P.parsePageRange(opts && opts.pageRange, total);
    if (!idx.length) throw new Error('頁面範圍無效或超出總頁數（共 ' + total + ' 頁）');
    if (op === 'rotate') {
      const deg = +(opts.rotateDeg || 90);
      idx.forEach(i => {
        const page = doc.getPage(i);
        page.setRotation(PDFLib.degrees(((page.getRotation().angle + deg) % 360 + 360) % 360));
      });
      return out(P.baseOf(file.name) + '-rotated.pdf',
        new Blob([await doc.save()], { type: 'application/pdf' }));
    }
    if (op === 'delete') {
      if (!idx.length) throw new Error('頁面範圍無效');
      const keep = doc.getPageIndices().filter(i => !idx.includes(i));
      if (!keep.length) throw new Error('唔可以刪晒所有頁');
      const nd = await PDFLib.PDFDocument.create();
      (await nd.copyPages(doc, keep)).forEach(p => nd.addPage(p));
      return out(P.baseOf(file.name) + '-trimmed.pdf',
        new Blob([await nd.save()], { type: 'application/pdf' }), '保留 ' + keep.length + ' 頁');
    }
    if (op === 'extract' || op === 'reorder') {
      if (!idx.length) throw new Error('頁面範圍無效');
      const nd = await PDFLib.PDFDocument.create();
      (await nd.copyPages(doc, idx)).forEach(p => nd.addPage(p));
      return out(P.baseOf(file.name) + (op === 'reorder' ? '-reordered.pdf' : '-extract.pdf'),
        new Blob([await nd.save()], { type: 'application/pdf' }), idx.length + ' 頁');
    }
    if (op === 'pagenum' || op === 'watermark') {
      const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
      const pages = doc.getPages();
      pages.forEach((page, i) => {
        const { width, height } = page.getSize();
        if (op === 'pagenum') {
          const label = (i + 1) + ' / ' + pages.length;
          page.drawText(label, {
            x: width / 2 - font.widthOfTextAtSize(label, 11) / 2, y: 24,
            size: 11, font, color: PDFLib.rgb(0.35, 0.35, 0.35)
          });
        } else {
          const text = (opts && opts.watermarkText) || 'ConvertBridge HK';
          const size = Math.max(28, width / 12);
          page.drawText(text, {
            x: width / 2 - font.widthOfTextAtSize(text, size) / 2, y: height / 2,
            size, font, color: PDFLib.rgb(0.6, 0.6, 0.6), opacity: 0.28,
            rotate: PDFLib.degrees(35)
          });
        }
      });
      return out(P.baseOf(file.name) + (op === 'pagenum' ? '-numbered.pdf' : '-watermark.pdf'),
        new Blob([await doc.save()], { type: 'application/pdf' }),
        op === 'watermark' ? '水印只支援英文/數字字型，中文水印請用桌面增強版' : '');
    }
    throw new Error('未知 PDF 操作');
  }
  async function renderPdfPages(file, scale) {
    const pdfjs = await lib.pdfjs();
    const bytes = await fileBytes(file);
    let pdf;
    try {
      pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
    } catch (e) {
      if (e && e.name === 'PasswordException') throw new Error('PDF 有密碼保護，請先解除密碼（只限你有權開啟嘅檔案）。');
      throw new Error('PDF 開唔到：' + (e && e.message || e));
    }
    if (pdf.numPages > MAX_PAGES) throw new Error('頁數超過 ' + MAX_PAGES + ' 頁上限');
    const canvases = [];
    let totalPixels = 0;
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: scale || 2 });
      checkPixels(viewport.width, viewport.height);
      totalPixels += viewport.width * viewport.height;
      if (totalPixels > 400 * 1000 * 1000) {
        throw new Error('PDF 總像素太大（頁數多或解像度高），請降低 DPI、分批或用桌面增強版');
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      canvases.push(canvas);
    }
    return { pdf, canvases };
  }
  async function pdfToImages(file, toExt, opts) {
    const scale = opts && opts.dpi ? +opts.dpi / 72 : 2;
    const { canvases } = await renderPdfPages(file, scale);
    const q = opts && opts.quality ? +opts.quality / 100 : 0.92;
    const results = [];
    for (let i = 0; i < canvases.length; i++) {
      const blob = await canvasBlob(canvases[i], toExt, q);
      results.push(out(P.baseOf(file.name) + '-p' + (i + 1) + '.' + toExt, blob,
        canvases[i].width + '×' + canvases[i].height));
    }
    return results;
  }
  async function pdfExtractText(file) {
    const pdfjs = await lib.pdfjs();
    const bytes = await fileBytes(file);
    const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
    if (pdf.numPages > MAX_PAGES) throw new Error('頁數超過上限');
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      let line = '', lastY = null;
      const lines = [];
      tc.items.forEach(item => {
        const y = Math.round(item.transform[5]);
        if (lastY !== null && Math.abs(y - lastY) > 2) { lines.push(line); line = ''; }
        line += item.str + (item.hasEOL ? '\n' : ' ');
        lastY = y;
        if (item.hasEOL) { lines.push(line); line = ''; lastY = null; }
      });
      if (line.trim()) lines.push(line);
      pages.push(lines.map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean));
    }
    return pages;
  }
  async function pdfToTextFile(file, ext) {
    const pages = await pdfExtractText(file);
    const totalChars = pages.flat().join('').length;
    if (totalChars < 20) {
      throw new Error('呢份 PDF 抽唔到文字（可能係掃描檔），請改用「OCR」工具。');
    }
    const note = pages.length + ' 頁，' + totalChars + ' 字';
    if (ext === 'md') {
      const md = pages.map((lines, i) => '## 第 ' + (i + 1) + ' 頁\n\n' + lines.join('\n\n')).join('\n\n');
      return out(P.baseOf(file.name) + '.md', textBlob(md, 'text/markdown'), note);
    }
    const txt = pages.map(lines => lines.join('\n')).join('\n\n---\n\n');
    return out(P.baseOf(file.name) + '.txt', textBlob(txt), note);
  }
  async function pdfToWord(file) {
    const pages = await pdfExtractText(file);
    const totalChars = pages.flat().join('').length;
    if (totalChars < 20) throw new Error('呢份 PDF 抽唔到文字（可能係掃描檔），請改用「OCR」工具轉 Word。');
    const docx = await lib.docx();
    const children = [];
    pages.forEach((lines, i) => {
      if (i > 0) children.push(new docx.Paragraph({ children: [new docx.PageBreak()] }));
      lines.forEach(line => children.push(new docx.Paragraph({
        children: [new docx.TextRun(line)],
        spacing: { after: 120 }
      })));
    });
    const doc = new docx.Document({ sections: [{ children }] });
    const blob = await docx.Packer.toBlob(doc);
    return out(P.baseOf(file.name) + '.docx', blob,
      '文字型 PDF 抽字重排；多欄/表格版面唔保證還原，轉完請檢查');
  }
  async function pdfToPptx(file) {
    const { canvases } = await renderPdfPages(file, 1.6);
    const PptxGenJS = await lib.pptx();
    const pptx = new PptxGenJS();
    pptx.defineLayout({ name: 'CB', width: 13.33, height: 7.5 });
    pptx.layout = 'CB';
    for (const canvas of canvases) {
      const slide = pptx.addSlide();
      const data = canvas.toDataURL('image/jpeg', 0.9);
      const ratio = Math.min(13.33 / canvas.width, 7.5 / canvas.height);
      const w = canvas.width * ratio, h = canvas.height * ratio;
      slide.addImage({ data, x: (13.33 - w) / 2, y: (7.5 - h) / 2, w, h });
    }
    const blob = await pptx.write({ outputType: 'blob' });
    return out(P.baseOf(file.name) + '.pptx', blob,
      canvases.length + ' 頁轉投影片圖片；文字唔可直接編輯');
  }
  async function pdfCompress(file, opts) {
    const mode = (opts && opts.compressMode) || 'strong';
    if (mode === 'light') {
      const { doc } = await loadPdfLibDoc(file);
      const bytes = await doc.save({ useObjectStreams: true });
      return out(P.baseOf(file.name) + '-compressed.pdf',
        new Blob([bytes], { type: 'application/pdf' }),
        P.fmtBytes(file.size) + ' → ' + P.fmtBytes(bytes.length) + '（保留文字層）');
    }
    const scale = opts && opts.dpi ? +opts.dpi / 72 : 1.5;
    const q = opts && opts.quality ? +opts.quality / 100 : 0.72;
    const { canvases } = await renderPdfPages(file, scale);
    const PDFLib = await lib.pdfLib();
    const pdf = await PDFLib.PDFDocument.create();
    for (const canvas of canvases) {
      const jpg = new Uint8Array(await (await canvasBlob(canvas, 'jpg', q)).arrayBuffer());
      const img = await pdf.embedJpg(jpg);
      const page = pdf.addPage([canvas.width / scale, canvas.height / scale]);
      page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
    }
    const bytes = await pdf.save({ useObjectStreams: true });
    return out(P.baseOf(file.name) + '-compressed.pdf',
      new Blob([bytes], { type: 'application/pdf' }),
      P.fmtBytes(file.size) + ' → ' + P.fmtBytes(bytes.length) + '（影像化，文字層會消失）');
  }
  async function qpdfRun(file, args, outName) {
    const base = 'https://cdn.jsdelivr.net/npm/@neslinesli93/qpdf-wasm@0.3.1/dist/';
    let createModule;
    try {
      await loadScript(base + 'qpdf.js');
      createModule = global.Module;
      if (typeof createModule !== 'function') throw new Error('qpdf module missing');
    } catch (e) {
      throw new Error('qpdf 引擎下載失敗（首次使用需要網絡），請檢查網絡後重試，或用桌面增強版。');
    }
    const qpdf = await createModule({ locateFile: () => base + 'qpdf.wasm', noInitialRun: true });
    const bytes = await fileBytes(file);
    qpdf.FS.writeFile('/input.pdf', bytes);
    let code;
    try { code = qpdf.callMain(args); } catch (e) { code = (e && e.status) || 1; }
    if (code !== 0) {
      throw new Error('qpdf 處理失敗（代碼 ' + code + '）。密碼錯誤或檔案損壞都會咁；只可處理你有權開啟嘅檔案。');
    }
    const result = qpdf.FS.readFile('/output.pdf');
    return out(outName, new Blob([result], { type: 'application/pdf' }));
  }
  async function pdfEncrypt(file, opts) {
    const pw = (opts && opts.password) || '';
    if (!pw) throw new Error('請先輸入要設定嘅密碼');
    return qpdfRun(file,
      ['--encrypt', pw, pw, '256', '--', '/input.pdf', '/output.pdf'],
      P.baseOf(file.name) + '-encrypted.pdf');
  }
  async function pdfDecrypt(file, opts) {
    const pw = (opts && opts.password) || '';
    const args = [];
    if (pw) args.push('--password=' + pw);
    args.push('--decrypt', '/input.pdf', '/output.pdf');
    return qpdfRun(file, args, P.baseOf(file.name) + '-decrypted.pdf');
  }
  async function svgToPdf(file) {
    await lib.svg2pdf();
    const jsPDF = await lib.jspdf();
    const purify = await lib.purify();
    const clean = purify.sanitize(await file.text(), { USE_PROFILES: { svg: true, svgFilters: true } });
    const holder = document.createElement('div');
    holder.innerHTML = clean;
    const svgEl = holder.querySelector('svg');
    if (!svgEl) throw new Error('SVG 內容無效');
    const vb = (svgEl.getAttribute('viewBox') || '0 0 800 600').split(/[\s,]+/).map(Number);
    const w = vb[2] || 800, h = vb[3] || 600;
    const pdf = new jsPDF({ unit: 'pt', format: [w, h], orientation: w > h ? 'landscape' : 'portrait' });
    await pdf.svg(svgEl, { x: 0, y: 0, width: w, height: h });
    return out(P.baseOf(file.name) + '.pdf', pdf.output('blob'), '向量轉換');
  }

  /* ---------- HTML 渲染做 PDF / 圖片 ---------- */
  async function htmlToCanvases(html, opts) {
    const purify = await lib.purify();
    const html2canvas = await lib.html2canvas();
    const clean = purify.sanitize(html, { USE_PROFILES: { html: true } });
    const holder = document.createElement('div');
    holder.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;background:#fff;color:#111;' +
      'font-family:"Noto Sans TC","PingFang HK","Microsoft JhengHei",sans-serif;font-size:15px;line-height:1.7;padding:48px;box-sizing:border-box;';
    holder.innerHTML = clean;
    holder.querySelectorAll('img').forEach(img => { img.style.maxWidth = '100%'; });
    holder.querySelectorAll('table').forEach(t => { t.style.borderCollapse = 'collapse'; t.style.width = '100%'; });
    holder.querySelectorAll('td,th').forEach(td => { td.style.border = '1px solid #ccc'; td.style.padding = '6px 8px'; });
    document.body.appendChild(holder);
    try {
      await new Promise(r => setTimeout(r, 60));
      if (holder.scrollHeight * 794 * 4 > MAX_CANVAS_PIXELS * 4) {
        throw new Error('文件太長，瀏覽器渲染唔到，請分段處理或用桌面增強版');
      }
      const canvas = await html2canvas(holder, { scale: (opts && opts.scale) || 2, backgroundColor: '#ffffff', logging: false });
      if (canvas.width * canvas.height > MAX_CANVAS_PIXELS * 4) {
        throw new Error('文件太長，瀏覽器渲染唔到，請分段處理或用桌面增強版');
      }
      // 按 A4 比例切頁
      const pageH = Math.floor(canvas.width * 297 / 210);
      const pages = [];
      for (let y = 0; y < canvas.height; y += pageH) {
        const h = Math.min(pageH, canvas.height - y);
        const c = document.createElement('canvas');
        c.width = canvas.width; c.height = pageH;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
        pages.push(c);
        if (pages.length > MAX_PAGES) throw new Error('頁數超過上限');
      }
      return pages.length ? pages : [canvas];
    } finally { holder.remove(); }
  }
  async function canvasesToPdf(canvases, quality) {
    const PDFLib = await lib.pdfLib();
    const pdf = await PDFLib.PDFDocument.create();
    for (const canvas of canvases) {
      const jpg = new Uint8Array(await (await canvasBlob(canvas, 'jpg', quality || 0.92)).arrayBuffer());
      const img = await pdf.embedJpg(jpg);
      const page = pdf.addPage([595.28, 841.89]);
      page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
    }
    return new Blob([await pdf.save()], { type: 'application/pdf' });
  }
  async function htmlToPdfBlob(html, opts) {
    const pages = await htmlToCanvases(html, opts);
    return { blob: await canvasesToPdf(pages), pages: pages.length };
  }

  /* ---------- Office ---------- */
  async function docxToHtml(file) {
    const mammoth = await lib.mammoth();
    const buf = await file.arrayBuffer();
    const result = await mammoth.convertToHtml({ arrayBuffer: buf });
    return result.value;
  }
  async function docxConvert(file, to, opts) {
    checkFile(file);
    if (to === 'md') {
      const html = await docxToHtml(file);
      const TurndownService = await lib.turndown();
      const md = new TurndownService({ headingStyle: 'atx' }).turndown(html);
      return out(P.baseOf(file.name) + '.md', textBlob(md, 'text/markdown'));
    }
    if (to === 'html') {
      const html = await docxToHtml(file);
      const purify = await lib.purify();
      const clean = purify.sanitize(html, { USE_PROFILES: { html: true } });
      const full = '<!DOCTYPE html>\n<html lang="zh-Hant"><head><meta charset="utf-8"><title>' +
        P.xmlEscape(P.baseOf(file.name)) + '</title></head><body>\n' + clean + '\n</body></html>';
      return out(P.baseOf(file.name) + '.html', textBlob(full, 'text/html'));
    }
    if (to === 'txt') {
      const mammoth = await lib.mammoth();
      const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
      return out(P.baseOf(file.name) + '.txt', textBlob(result.value));
    }
    const html = await docxToHtml(file);
    if (to === 'pdf') {
      const { blob, pages } = await htmlToPdfBlob(html, opts);
      return out(P.baseOf(file.name) + '.pdf', blob, pages + ' 頁（版面近似，複雜排版請檢查）');
    }
    if (to === 'jpg' || to === 'png') {
      const pages = await htmlToCanvases(html, opts);
      const results = [];
      for (let i = 0; i < pages.length; i++) {
        results.push(out(P.baseOf(file.name) + '-p' + (i + 1) + '.' + to,
          await canvasBlob(pages[i], to, 0.92)));
      }
      return results;
    }
    throw new Error('不支援嘅 Word 輸出格式');
  }
  async function readWorkbook(file) {
    const XLSX = await lib.xlsx();
    const bytes = await fileBytes(file);
    return { XLSX, wb: XLSX.read(bytes, { type: 'array' }) };
  }
  async function sheetRows(file) {
    const ext = P.extOf(file.name);
    if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
      const { text } = await fileText(file);
      return P.parseDelimited(text, ext === 'tsv' ? '\t' : ',');
    }
    const { XLSX, wb } = await readWorkbook(file);
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
  }
  async function xlsxConvert(file, to, opts) {
    checkFile(file);
    const { XLSX, wb } = await readWorkbook(file);
    const sheetName = wb.SheetNames[0];
    const ws = wb.Sheets[sheetName];
    if (to === 'csv' || to === 'tsv') {
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
      const cleaned = P.cleanRows(rows, opts || {});
      return out(P.baseOf(file.name) + '.' + to,
        textBlob('\uFEFF' + P.toDelimited(cleaned, to === 'tsv' ? '\t' : ','), 'text/csv'),
        '工作表「' + sheetName + '」，' + cleaned.length + ' 行');
    }
    if (to === 'json') {
      const objs = XLSX.utils.sheet_to_json(ws, { defval: '' });
      return out(P.baseOf(file.name) + '.json',
        textBlob(JSON.stringify(objs, null, 2), 'application/json'),
        objs.length + ' 筆記錄（第一個工作表「' + sheetName + '」）');
    }
    if (to === 'pdf') {
      const html = XLSX.utils.sheet_to_html(ws);
      const { blob, pages } = await htmlToPdfBlob(html, opts);
      return out(P.baseOf(file.name) + '.pdf', blob, pages + ' 頁（第一個工作表）');
    }
    if (to === 'html') {
      return out(P.baseOf(file.name) + '.html',
        textBlob('<!DOCTYPE html>\n<html lang="zh-Hant"><head><meta charset="utf-8"></head><body>' +
          XLSX.utils.sheet_to_html(ws) + '</body></html>', 'text/html'),
        '第一個工作表「' + sheetName + '」');
    }
    throw new Error('不支援嘅 Excel 輸出格式');
  }
  async function pptxSlides(file) {
    const zip = await loadZipContainer(file);
    const names = Object.keys(zip.files)
      .filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a, b) => (+a.match(/(\d+)/)[1]) - (+b.match(/(\d+)/)[1]));
    if (!names.length) throw new Error('PowerPoint 檔案入面搵唔到投影片');
    if (names.length > MAX_PAGES) throw new Error('投影片數量超過上限');
    const slides = [];
    for (const name of names) {
      const xml = await zip.file(name).async('string');
      const texts = [];
      const re = /<a:t>([^<]*)<\/a:t>/g;
      let m;
      while ((m = re.exec(xml))) texts.push(m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
      slides.push({ texts });
    }
    return slides;
  }
  async function pptxConvert(file, to, opts) {
    checkFile(file);
    const slides = await pptxSlides(file);
    if (to === 'txt' || to === 'md') {
      const body = slides.map((s, i) =>
        (to === 'md' ? '## 投影片 ' + (i + 1) + '\n\n' : '--- 投影片 ' + (i + 1) + ' ---\n') +
        s.texts.join('\n')).join('\n\n');
      return out(P.baseOf(file.name) + '.' + to, textBlob(body, to === 'md' ? 'text/markdown' : 'text/plain'),
        slides.length + ' 張投影片（只抽文字）');
    }
    // pdf / images：用文字重排渲染（誠實標示唔係原版面）
    const canvases = slides.map((s, i) => {
      const c = document.createElement('canvas');
      c.width = 1600; c.height = 900;
      const ctx = c.getContext('2d');
      const grad = ctx.createLinearGradient(0, 0, 1600, 900);
      grad.addColorStop(0, '#fff7e8'); grad.addColorStop(1, '#ffe3c2');
      ctx.fillStyle = grad; ctx.fillRect(0, 0, 1600, 900);
      ctx.fillStyle = '#8a5a12';
      ctx.font = 'bold 30px sans-serif';
      ctx.fillText((i + 1) + ' / ' + slides.length, 60, 70);
      ctx.fillStyle = '#2b2118';
      let y = 170;
      s.texts.forEach((t, ti) => {
        const size = ti === 0 ? 54 : 36;
        ctx.font = (ti === 0 ? 'bold ' : '') + size + 'px "Noto Sans TC","PingFang HK",sans-serif';
        wrapText(ctx, t, 60, y, 1480, size * 1.35).forEach(line => { ctx.fillText(line, 60, y); y += size * 1.35; });
        y += 18;
      });
      return c;
    });
    if (to === 'pdf') {
      const PDFLib = await lib.pdfLib();
      const pdf = await PDFLib.PDFDocument.create();
      for (const canvas of canvases) {
        const jpg = new Uint8Array(await (await canvasBlob(canvas, 'jpg', 0.92)).arrayBuffer());
        const img = await pdf.embedJpg(jpg);
        const page = pdf.addPage([960, 540]);
        page.drawImage(img, { x: 0, y: 0, width: 960, height: 540 });
      }
      return out(P.baseOf(file.name) + '.pdf',
        new Blob([await pdf.save()], { type: 'application/pdf' }),
        slides.length + ' 張投影片（文字重排版，唔係原設計版面；高還原請用桌面增強版）');
    }
    const results = [];
    for (let i = 0; i < canvases.length; i++) {
      results.push(out(P.baseOf(file.name) + '-slide' + (i + 1) + '.' + to,
        await canvasBlob(canvases[i], to, 0.92),
        '文字重排版，唔係原設計版面'));
    }
    return results;
  }
  function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
    const lines = [];
    let line = '';
    for (const ch of String(text)) {
      if (ctx.measureText(line + ch).width > maxWidth && line) { lines.push(line); line = ch; }
      else line += ch;
    }
    if (line) lines.push(line);
    return lines.length ? lines : [''];
  }

  /* ---------- 表格 / 數據 ---------- */
  async function dataConvert(file, to, opts) {
    checkFile(file);
    const ext = P.extOf(file.name);
    let rows = null, objs = null, rawObj = null;
    if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
      const { text, encoding } = await fileText(file, opts && opts.encoding);
      rows = P.parseDelimited(text, ext === 'tsv' ? '\t' : ',');
      if (opts) opts._srcEncoding = encoding;
    } else if (ext === 'json') {
      const { text } = await fileText(file);
      rawObj = JSON.parse(text);
      if (Array.isArray(rawObj)) { objs = rawObj; rows = P.objectsToRows(rawObj); }
    } else if (ext === 'xml') {
      const { text } = await fileText(file);
      rawObj = P.xmlToJson(text);
    } else if (ext === 'yaml' || ext === 'yml') {
      const yaml = await lib.yaml();
      const { text } = await fileText(file);
      rawObj = yaml.load(text);
      if (Array.isArray(rawObj)) { objs = rawObj; rows = P.objectsToRows(rawObj); }
    } else if (['xlsx', 'xls', 'ods'].includes(ext)) {
      rows = await sheetRows(file);
    } else throw new Error('不支援嘅數據格式：' + ext);
    if (rows && (opts && (opts.dedupe || opts.trim !== false))) rows = P.cleanRows(rows, opts || {});
    if (!objs && rows) objs = P.rowsToObjects(rows);
    if (!rawObj && objs) rawObj = objs;

    if (to === 'csv' || to === 'tsv') {
      if (!rows) throw new Error('呢份數據唔係表格形狀，轉唔到 CSV');
      return out(P.baseOf(file.name) + '.' + to,
        textBlob('\uFEFF' + P.toDelimited(rows, to === 'tsv' ? '\t' : ','), 'text/csv'),
        rows.length + ' 行');
    }
    if (to === 'json') {
      return out(P.baseOf(file.name) + '.json',
        textBlob(JSON.stringify(rawObj, null, 2), 'application/json'));
    }
    if (to === 'xml') {
      return out(P.baseOf(file.name) + '.xml',
        textBlob(P.jsonToXml(Array.isArray(rawObj) ? { row: rawObj } : rawObj, 'root'), 'application/xml'));
    }
    if (to === 'yaml') {
      const yaml = await lib.yaml();
      return out(P.baseOf(file.name) + '.yaml', textBlob(yaml.dump(rawObj), 'text/yaml'));
    }
    if (to === 'xlsx' || to === 'ods') {
      if (!rows) throw new Error('呢份數據唔係表格形狀，轉唔到 Excel');
      const XLSX = await lib.xlsx();
      const ws = XLSX.utils.aoa_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
      const arr = XLSX.write(wb, { bookType: to === 'ods' ? 'ods' : 'xlsx', type: 'array' });
      return out(P.baseOf(file.name) + '.' + to,
        new Blob([arr], { type: 'application/octet-stream' }), rows.length + ' 行');
    }
    if (to === 'html') {
      if (!rows) throw new Error('呢份數據唔係表格形狀');
      const html = '<table>' + rows.map((r, i) =>
        '<tr>' + r.map(c => '<' + (i === 0 ? 'th' : 'td') + '>' + P.xmlEscape(c) + '</' + (i === 0 ? 'th' : 'td') + '>').join('') + '</tr>').join('') + '</table>';
      return out(P.baseOf(file.name) + '.html',
        textBlob('<!DOCTYPE html>\n<html lang="zh-Hant"><head><meta charset="utf-8"></head><body>' + html + '</body></html>', 'text/html'));
    }
    throw new Error('不支援嘅輸出格式');
  }
  async function previewTable(file) {
    const rows = await sheetRows(file).catch(async () => {
      const ext = P.extOf(file.name);
      if (ext === 'json') {
        const { text } = await fileText(file);
        const obj = JSON.parse(text);
        return Array.isArray(obj) ? P.objectsToRows(obj) : [['key', 'value']].concat(Object.entries(obj).map(([k, v]) => [k, JSON.stringify(v)]));
      }
      throw new Error('預覽唔到呢個格式');
    });
    return rows.slice(0, 21);
  }

  /* ---------- Markdown / HTML / TXT / EPUB ---------- */
  async function mdToHtml(md) {
    const marked = await lib.marked();
    const purify = await lib.purify();
    const html = marked.parse(md);
    return purify.sanitize(html, { USE_PROFILES: { html: true } });
  }
  async function htmlToDocxBlob(html) {
    const docx = await lib.docx();
    const purify = await lib.purify();
    const clean = purify.sanitize(html, { USE_PROFILES: { html: true } });
    const parsed = new DOMParser().parseFromString(clean, 'text/html');
    const holder = parsed.body;
    const children = [];
    function runs(el, bold, italic) {
      const out = [];
      el.childNodes.forEach(n => {
        if (n.nodeType === 3) out.push(new docx.TextRun({ text: n.textContent, bold, italic }));
        else if (n.nodeType === 1) {
          const tag = n.tagName.toLowerCase();
          if (tag === 'br') out.push(new docx.TextRun({ break: 1 }));
          else out.push(...runs(n, bold || tag === 'strong' || tag === 'b', italic || tag === 'em' || tag === 'i'));
        }
      });
      return out;
    }
    holder.childNodes.forEach(node => {
      if (node.nodeType === 3) {
        if (node.textContent.trim()) children.push(new docx.Paragraph(node.textContent.trim()));
        return;
      }
      const tag = node.tagName.toLowerCase();
      if (/^h[1-6]$/.test(tag)) {
        children.push(new docx.Paragraph({
          text: node.textContent,
          heading: docx.HeadingLevel['HEADING_' + tag[1]]
        }));
      } else if (tag === 'ul' || tag === 'ol') {
        node.querySelectorAll(':scope > li').forEach(li => {
          children.push(new docx.Paragraph({
            children: runs(li), bullet: tag === 'ul' ? { level: 0 } : undefined,
            numbering: tag === 'ol' ? { reference: 'cb-num', level: 0 } : undefined
          }));
        });
      } else if (tag === 'table') {
        const rows = [];
        node.querySelectorAll('tr').forEach(tr => {
          const cells = [];
          tr.querySelectorAll('th,td').forEach(td => {
            cells.push(new docx.TableCell({ children: [new docx.Paragraph(td.textContent.trim())] }));
          });
          if (cells.length) rows.push(new docx.TableRow({ children: cells }));
        });
        if (rows.length) children.push(new docx.Table({ rows }));
      } else if (tag === 'pre') {
        children.push(new docx.Paragraph({ children: [new docx.TextRun({ text: node.textContent, font: 'Consolas' })] }));
      } else if (node.textContent.trim()) {
        children.push(new docx.Paragraph({ children: runs(node) }));
      }
    });
    if (!children.length) children.push(new docx.Paragraph(''));
    const doc = new docx.Document({
      numbering: { config: [{ reference: 'cb-num', levels: [{ level: 0, format: 'decimal', text: '%1.', alignment: 'left' }] }] },
      sections: [{ children }]
    });
    return docx.Packer.toBlob(doc);
  }
  async function textDocConvert(file, to, opts) {
    checkFile(file);
    const ext = P.extOf(file.name);
    const { text } = await fileText(file, opts && opts.encoding);
    let html = null, md = null, plain = null;
    if (ext === 'md' || ext === 'markdown') { md = text; html = await mdToHtml(text); plain = stripHtml(html); }
    else if (ext === 'html' || ext === 'htm') {
      const purify = await lib.purify();
      html = purify.sanitize(text, { USE_PROFILES: { html: true } });
      const TurndownService = await lib.turndown();
      md = new TurndownService({ headingStyle: 'atx' }).turndown(html);
      plain = stripHtml(html);
    } else { plain = text; md = text; html = '<pre style="white-space:pre-wrap">' + P.xmlEscape(text) + '</pre>'; }

    if (to === 'pdf') {
      const { blob, pages } = await htmlToPdfBlob(html, opts);
      return out(P.baseOf(file.name) + '.pdf', blob, pages + ' 頁');
    }
    if (to === 'docx') return out(P.baseOf(file.name) + '.docx', await htmlToDocxBlob(html));
    if (to === 'html') {
      return out(P.baseOf(file.name) + '.html', textBlob(
        '<!DOCTYPE html>\n<html lang="zh-Hant"><head><meta charset="utf-8"><title>' +
        P.xmlEscape(P.baseOf(file.name)) + '</title></head><body>\n' + html + '\n</body></html>', 'text/html'));
    }
    if (to === 'md') return out(P.baseOf(file.name) + '.md', textBlob(md, 'text/markdown'));
    if (to === 'txt') return out(P.baseOf(file.name) + '.txt', textBlob(plain));
    if (to === 'epub') return makeEpub(P.baseOf(file.name), html);
    throw new Error('不支援嘅輸出格式');
  }
  function stripHtml(html) {
    // DOMParser 文件唔會載入資源/執行事件，防惡意 EPUB/HTML XSS
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    doc.querySelectorAll('script,style').forEach(el => el.remove());
    return (doc.body ? doc.body.textContent : '')
      .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }
  async function makeEpub(title, html) {
    const JSZip = await lib.jszip();
    const zip = new JSZip();
    zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
    zip.file('META-INF/container.xml',
      '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
    const purify = await lib.purify();
    let body = purify.sanitize(html, { USE_PROFILES: { html: true } });
    body = body.replace(/<(br|hr|img|input|meta|link)([^>]*?)>/gi,
      (m, tag, attrs) => '<' + tag + attrs.replace(/\/$/, '') + '/>');
    zip.file('OEBPS/content.opf',
      '<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="bookid" version="3.0">' +
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">urn:uuid:' +
      (crypto.randomUUID ? crypto.randomUUID() : Date.now()) + '</dc:identifier><dc:title>' +
      P.xmlEscape(title) + '</dc:title><dc:language>zh-Hant</dc:language>' +
      '<meta property="dcterms:modified">' + new Date().toISOString().replace(/\.\d+Z$/, 'Z') +
      '</meta></metadata>' +
      '<manifest><item id="chap" href="chap.xhtml" media-type="application/xhtml+xml"/></manifest>' +
      '<spine><itemref idref="chap"/></spine></package>');
    zip.file('OEBPS/chap.xhtml',
      '<?xml version="1.0" encoding="UTF-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>' +
      P.xmlEscape(title) + '</title></head><body>' + body + '</body></html>');
    const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip' });
    return out(title + '.epub', blob);
  }
  async function epubToText(file, to) {
    const zip = await loadZipContainer(file);
    const names = Object.keys(zip.files).filter(n => /\.(xhtml|html|htm)$/i.test(n)).sort();
    if (!names.length) throw new Error('EPUB 入面搵唔到內容（有 DRM 嘅電子書唔支援，亦唔會破解）');
    const parts = [];
    for (const n of names) {
      const html = await zip.file(n).async('string');
      parts.push(stripHtml(html));
    }
    const text = parts.filter(Boolean).join('\n\n');
    if (to === 'md') return out(P.baseOf(file.name) + '.md', textBlob(text, 'text/markdown'));
    return out(P.baseOf(file.name) + '.txt', textBlob(text));
  }

  /* ---------- 壓縮封存 ---------- */
  async function zipCreate(files, opts) {
    const JSZip = await lib.jszip();
    const zip = new JSZip();
    const used = {};
    for (const f of files) {
      checkFile(f);
      const path = uniquePath(P.sanitizePath(f.webkitRelativePath || f.name), used);
      zip.file(path, await f.arrayBuffer());
    }
    const level = opts && opts.zipLevel !== undefined ? +opts.zipLevel : 6;
    const blob = await zip.generateAsync({
      type: 'blob', compression: level === 0 ? 'STORE' : 'DEFLATE',
      compressionOptions: { level }
    });
    return out('convertbridge-archive.zip', blob, files.length + ' 個檔案');
  }
  async function zipExtract(file) {
    const JSZip = await lib.jszip();
    const zip = await JSZip.loadAsync(await fileBytes(file));
    const entries = Object.values(zip.files).filter(e => !e.dir);
    if (entries.length > MAX_ZIP_ENTRIES) throw new Error('壓縮檔入面檔案太多（>' + MAX_ZIP_ENTRIES + '）');
    let declaredTotal = 0;
    entries.forEach(e => {
      const d = e._data && e._data.uncompressedSize;
      if (typeof d === 'number') declaredTotal += d;
    });
    if (declaredTotal > MAX_ZIP_TOTAL) {
      throw new Error('解壓後總大小超過上限（可能係壓縮炸彈），已拒絕');
    }
    const results = [];
    let total = 0;
    for (const entry of entries) {
      if (!P.isSafeArchivePath(entry.name)) throw new Error('壓縮檔含不安全路徑，已拒絕：' + entry.name);
      const blob = await entry.async('blob');
      total += blob.size;
      if (total > MAX_ZIP_TOTAL) throw new Error('解壓後總大小超過上限（可能係壓縮炸彈），已停止');
      results.push(out(entry.name.split('/').pop(), blob, entry.name));
    }
    if (!results.length) throw new Error('壓縮檔係空嘅');
    return results;
  }
  async function tarCreateTool(files) {
    const items = [];
    const used = {};
    for (const f of files) {
      checkFile(f);
      items.push({
        name: uniquePath(P.sanitizePath(f.webkitRelativePath || f.name), used),
        data: await fileBytes(f)
      });
    }
    return out('convertbridge-archive.tar',
      new Blob([P.tarCreate(items)], { type: 'application/x-tar' }), files.length + ' 個檔案');
  }
  async function tarExtract(file) {
    let bytes = await fileBytes(file);
    if (P.extOf(file.name) === 'gz' || /\.tar\.gz$|\.tgz$/i.test(file.name)) {
      bytes = await gunzip(bytes);
    }
    const items = P.tarParse(bytes);
    if (!items.length) throw new Error('TAR 入面搵唔到檔案');
    if (items.length > MAX_ZIP_ENTRIES) throw new Error('檔案太多');
    let total = 0;
    return items.map(it => {
      if (!P.isSafeArchivePath(it.name)) throw new Error('含不安全路徑，已拒絕：' + it.name);
      total += it.data.length;
      if (total > MAX_ZIP_TOTAL) throw new Error('解壓後總大小超過上限');
      return out(it.name.split('/').pop(), new Blob([it.data]), it.name);
    });
  }
  async function gzipTool(file) {
    const bytes = await fileBytes(file);
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    const blob = await new Response(stream).blob();
    return out(file.name + '.gz', blob, P.fmtBytes(file.size) + ' → ' + P.fmtBytes(blob.size));
  }
  async function gunzip(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_ZIP_TOTAL) {
        try { await reader.cancel(); } catch (e) { /* ignore */ }
        throw new Error('解壓後總大小超過上限（可能係壓縮炸彈），已停止');
      }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let off = 0;
    chunks.forEach(c => { out.set(c, off); off += c.length; });
    return out;
  }
  async function gunzipTool(file) {
    const bytes = await gunzip(await fileBytes(file));
    const name = file.name.replace(/\.gz$/i, '') || 'output';
    if (/\.tar$/i.test(name)) {
      const items = P.tarParse(bytes);
      if (items.length > MAX_ZIP_ENTRIES) throw new Error('檔案太多');
      let total = 0;
      return items.map(it => {
        if (!P.isSafeArchivePath(it.name)) throw new Error('含不安全路徑');
        total += it.data.length;
        if (total > MAX_ZIP_TOTAL) throw new Error('解壓後總大小超過上限');
        return out(it.name.split('/').pop(), new Blob([it.data]), it.name);
      });
    }
    return out(name, new Blob([bytes]));
  }

  /* ---------- 字幕 ---------- */
  async function subtitleConvert(file, to, opts) {
    const { text } = await fileText(file, opts && opts.encoding);
    let cues = P.parseSubtitles(text, P.extOf(file.name));
    if (!cues.length) throw new Error('讀唔到字幕內容，請檢查格式');
    const offset = opts && opts.offsetSec ? +opts.offsetSec : 0;
    if (offset) cues = P.offsetCues(cues, offset);
    if (to === 'txt') {
      return out(P.baseOf(file.name) + '.txt', textBlob(cues.map(c => c.text).join('\n')),
        cues.length + ' 句');
    }
    return out(P.baseOf(file.name) + '.' + to,
      textBlob(P.formatSubtitles(cues, to)), cues.length + ' 句' + (offset ? '，偏移 ' + offset + ' 秒' : ''));
  }

  /* ---------- 文字工具 ---------- */
  async function textTool(file, op, opts) {
    if (op === 'hash') {
      const bytes = await fileBytes(file);
      const lines = [];
      for (const algo of ['SHA-256', 'SHA-1', 'SHA-512']) {
        lines.push(algo + ': ' + await P.hashHex(algo, bytes));
      }
      lines.push('檔案: ' + file.name + ' (' + P.fmtBytes(file.size) + ')');
      return out(P.baseOf(file.name) + '-hash.txt', textBlob(lines.join('\n')));
    }
    const { text, encoding } = await fileText(file, opts && opts.encoding);
    if (op === 'encoding') {
      return out(P.baseOf(file.name) + '-utf8.txt',
        textBlob('\uFEFF' + text), '偵測編碼：' + encoding + ' → UTF-8');
    }
    if (op === 's2t' || op === 't2s') {
      const OpenCC = await lib.opencc();
      const converter = OpenCC.Converter(op === 's2t'
        ? { from: 'cn', to: 'hk' } : { from: 'hk', to: 'cn' });
      return out(P.baseOf(file.name) + (op === 's2t' ? '-繁體.txt' : '-简体.txt'),
        textBlob(converter(text)), op === 's2t' ? '簡體 → 香港繁體' : '香港繁體 → 簡體');
    }
    throw new Error('未知文字工具');
  }

  /* ---------- OCR（首次下載引擎） ---------- */
  let tesseractWorker = null;
  async function ocrRecognize(canvas, lang, onProgress) {
    if (!global.Tesseract) {
      await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
    }
    const langs = lang === 'chi_sim' ? 'chi_sim+eng' : lang === 'eng' ? 'eng' : 'chi_tra+eng';
    if (!tesseractWorker || tesseractWorker._langs !== langs) {
      if (tesseractWorker) { try { await tesseractWorker.terminate(); } catch (e) { /* ignore */ } }
      tesseractWorker = await global.Tesseract.createWorker(langs, 1, {
        logger: m => { if (onProgress && m.status === 'recognizing text') onProgress(m.progress); }
      });
      tesseractWorker._langs = langs;
    }
    const { data } = await tesseractWorker.recognize(canvas);
    return data;
  }
  async function ocrConvert(file, to, opts, onProgress) {
    checkFile(file);
    const ext = P.extOf(file.name);
    let canvases;
    if (ext === 'pdf') canvases = (await renderPdfPages(file, 2.2)).canvases;
    else canvases = [await decodeImage(file)];
    const lang = (opts && opts.ocrLang) || 'chi_tra';
    const pages = [];
    for (let i = 0; i < canvases.length; i++) {
      const data = await ocrRecognize(canvases[i], lang,
        p => onProgress && onProgress((i + p) / canvases.length));
      pages.push({ canvas: canvases[i], text: (data.text || '').trim(), words: data.words || [] });
    }
    const allText = pages.map(p => p.text).join('\n\n');
    if (!allText) throw new Error('OCR 辨識唔到文字，請用更清晰嘅圖片或檢查語言設定');
    const note = canvases.length + ' 頁，辨識結果請校對（手寫/模糊圖片準確率有限）';
    if (to === 'txt') return out(P.baseOf(file.name) + '-ocr.txt', textBlob(allText), note);
    if (to === 'md') {
      const md = pages.map((p, i) => '## 第 ' + (i + 1) + ' 頁\n\n' + p.text).join('\n\n');
      return out(P.baseOf(file.name) + '-ocr.md', textBlob(md, 'text/markdown'), note);
    }
    if (to === 'docx') {
      const html = pages.map(p => p.text.split(/\n+/).map(l => '<p>' + P.xmlEscape(l) + '</p>').join('')).join('<hr>');
      return out(P.baseOf(file.name) + '-ocr.docx', await htmlToDocxBlob(html), note);
    }
    if (to === 'pdf') {
      // 可搜尋 PDF：原圖 + 隱形文字層
      const PDFLib = await lib.pdfLib();
      const pdf = await PDFLib.PDFDocument.create();
      const font = await pdf.embedFont(PDFLib.StandardFonts.Helvetica);
      for (const p of pages) {
        const jpg = new Uint8Array(await (await canvasBlob(p.canvas, 'jpg', 0.88)).arrayBuffer());
        const img = await pdf.embedJpg(jpg);
        const pw = 595.28, ph = pw * p.canvas.height / p.canvas.width;
        const page = pdf.addPage([pw, ph]);
        page.drawImage(img, { x: 0, y: 0, width: pw, height: ph });
        const sx = pw / p.canvas.width, sy = ph / p.canvas.height;
        p.words.forEach(w => {
          if (!w.text || !w.bbox) return;
          const safe = w.text.replace(/[^\x20-\x7E]/g, '');
          if (!safe) return; // 標準字型唔支援中文隱形層，中文搜尋需桌面版
          try {
            page.drawText(safe, {
              x: w.bbox.x0 * sx, y: ph - w.bbox.y1 * sy,
              size: Math.max(6, (w.bbox.y1 - w.bbox.y0) * sy * 0.9),
              font, opacity: 0
            });
          } catch (e) { /* ignore */ }
        });
      }
      return out(P.baseOf(file.name) + '-ocr.pdf',
        new Blob([await pdf.save()], { type: 'application/pdf' }),
        note + '；英文/數字可搜尋，中文隱形文字層受瀏覽器字型限制');
    }
    throw new Error('不支援嘅 OCR 輸出');
  }

  /* ---------- 影音（FFmpeg.wasm，首次下載引擎） ---------- */
  let ffmpegInstance = null;
  async function getFFmpeg(onProgress) {
    if (ffmpegInstance) return ffmpegInstance;
    const base = 'https://cdn.jsdelivr.net/npm';
    try {
      await loadScript(base + '/@ffmpeg/ffmpeg@0.12.10/dist/umd/ffmpeg.js');
      await loadScript(base + '/@ffmpeg/util@0.12.1/dist/umd/index.js');
    } catch (e) {
      throw new Error('影音引擎下載失敗（首次使用需要網絡），請檢查網絡或用桌面增強版 BatchMedia Pro。');
    }
    const { FFmpeg } = global.FFmpegWASM;
    const { toBlobURL } = global.FFmpegUtil;
    const ffmpeg = new FFmpeg();
    if (onProgress) ffmpeg.on('progress', ({ progress }) => onProgress(Math.min(1, progress)));
    const coreBase = base + '/@ffmpeg/core@0.12.6/dist/esm';
    await ffmpeg.load({
      coreURL: coreBase + '/ffmpeg-core.js',
      wasmURL: coreBase + '/ffmpeg-core.wasm',
      classWorkerURL: await toBlobURL(
        base + '/@ffmpeg/ffmpeg@0.12.10/dist/umd/814.ffmpeg.js', 'text/javascript')
    });
    ffmpegInstance = ffmpeg;
    return ffmpeg;
  }
  async function mediaConvert(file, to, opts, onProgress) {
    checkFile(file);
    if (file.size > 200 * 1024 * 1024) {
      throw new Error('影音檔案超過 200MB，瀏覽器版處理唔到，請用桌面增強版 BatchMedia Pro。');
    }
    const ffmpeg = await getFFmpeg(onProgress);
    const inExt = P.extOf(file.name) || 'bin';
    const inName = 'input.' + inExt;
    await ffmpeg.writeFile(inName, new Uint8Array(await file.arrayBuffer()));
    const outName = 'output.' + to;
    const args = ['-i', inName];
    const start = opts && opts.trimStart ? String(opts.trimStart) : '';
    const dur = opts && opts.trimDuration ? String(opts.trimDuration) : '';
    if (start) args.splice(0, 0, '-ss', start);
    if (dur) args.push('-t', dur);
    const audioOnly = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'].includes(to);
    if (to === 'gif') {
      args.push('-vf', 'fps=10,scale=480:-1:flags=lanczos', '-loop', '0');
    } else if (to === 'jpg' || to === 'png') {
      args.push('-frames:v', '1');
    } else if (audioOnly) {
      args.push('-vn');
      if (to === 'mp3') args.push('-codec:a', 'libmp3lame', '-q:a', '2');
      if (to === 'm4a' || to === 'aac') args.push('-codec:a', 'aac', '-b:a', '192k');
      if (to === 'ogg') args.push('-codec:a', 'libvorbis', '-q:a', '5');
      if (to === 'flac') args.push('-codec:a', 'flac');
    } else if (to === 'mp4') {
      args.push('-codec:v', 'libx264', '-preset', 'veryfast',
        '-crf', String((opts && opts.crf) || 23),
        '-codec:a', 'aac', '-movflags', '+faststart');
      if (opts && opts.maxHeight) args.push('-vf', 'scale=-2:' + (+opts.maxHeight));
    } else if (to === 'webm') {
      // VP8 比 VP9 快好多，瀏覽器單線程先至實用；質素略低已喺說明標示
      args.push('-codec:v', 'libvpx', '-crf', '30', '-b:v', '1M',
        '-deadline', 'realtime', '-cpu-used', '8', '-codec:a', 'libopus');
    } else if (to === 'mkv' || to === 'mov') {
      args.push('-codec', 'copy');
    }
    args.push(outName);
    let code;
    try {
      code = await ffmpeg.exec(args);
    } catch (e) {
      throw new Error('影音轉換失敗：' + (e && e.message ? e.message : String(e)) +
        '。格式可能唔支援，請用桌面增強版。');
    }
    if (code !== 0) throw new Error('影音轉換失敗（代碼 ' + code + '），格式可能唔支援，請用桌面增強版。');
    const data = await ffmpeg.readFile(outName);
    try { await ffmpeg.deleteFile(inName); await ffmpeg.deleteFile(outName); } catch (e) { /* ignore */ }
    const mime = { mp4: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mov: 'video/quicktime',
      mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
      ogg: 'audio/ogg', gif: 'image/gif', jpg: 'image/jpeg', png: 'image/png' }[to] || 'application/octet-stream';
    return out(P.baseOf(file.name) + '.' + to, new Blob([data.buffer], { type: mime }),
      P.fmtBytes(file.size) + ' → ' + P.fmtBytes(data.length));
  }

  /* ---------- 工具登記表 ---------- */
  const IMG = ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'avif', 'heic', 'heif', 'tif', 'tiff', 'svg'];
  const VIDEO = ['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v'];
  const AUDIO = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'opus'];
  const SUB = ['srt', 'vtt', 'ass', 'ssa', 'ttml'];
  const TOOLS = [];
  function tool(id, cat, from, to, engine, run, opts) {
    TOOLS.push(Object.assign({ id, cat, from, to, engine, run }, opts || {}));
  }
  const each = fn => async (files, opts, prog) => {
    const results = [];
    const failures = [];
    for (let i = 0; i < files.length; i++) {
      try {
        const r = await fn(files[i], opts, p => prog && prog((i + p) / files.length));
        results.push(...(Array.isArray(r) ? r : [r]));
      } catch (e) {
        failures.push(files[i].name + '：' + (e && e.message ? e.message : String(e)));
      }
      if (prog) prog((i + 1) / files.length);
    }
    if (failures.length && !results.length) throw new Error(failures.join('；'));
    if (failures.length) {
      results.forEach(r => { r.note = (r.note ? r.note + '；' : '') +
        '部分檔案失敗：' + failures.join('；'); });
    }
    return results;
  };

  // PDF
  tool('pdf-word', 'pdf', ['pdf'], 'docx', 'local', each(f => pdfToWord(f)));
  tool('pdf-pptx', 'pdf', ['pdf'], 'pptx', 'local', each(f => pdfToPptx(f)));
  tool('pdf-merge', 'pdf', ['pdf'], 'pdf', 'local', files => pdfMerge(files).then(r => [r]), { multi: true });
  tool('img-pdf', 'pdf', IMG, 'pdf', 'local', (files, opts) => imagesToPdf(files, opts).then(r => [r]), { multi: true });
  tool('pdf-jpg', 'pdf', ['pdf'], 'jpg', 'local', each((f, o) => pdfToImages(f, 'jpg', o)));
  tool('pdf-png', 'pdf', ['pdf'], 'png', 'local', each((f, o) => pdfToImages(f, 'png', o)));
  tool('pdf-webp', 'pdf', ['pdf'], 'webp', 'local', each((f, o) => pdfToImages(f, 'webp', o)));
  tool('tif-pdf', 'pdf', ['tif', 'tiff'], 'pdf', 'local', each((f, o) => imagesToPdf([f], o)));
  tool('pdf-compress', 'pdf', ['pdf'], 'pdf', 'local', each((f, o) => pdfCompress(f, o)));
  tool('pdf-split', 'pdf', ['pdf'], 'pdf', 'local', each((f, o) => pdfSplit(f, o)));
  tool('pdf-encrypt', 'pdf', ['pdf'], 'pdf', 'download', each((f, o) => pdfEncrypt(f, o)), { needsPassword: true });
  tool('pdf-decrypt', 'pdf', ['pdf'], 'pdf', 'download', each((f, o) => pdfDecrypt(f, o)), { needsPassword: true });
  tool('svg-pdf', 'pdf', ['svg'], 'pdf', 'local', each(f => svgToPdf(f)));
  tool('pdf-rotate', 'pdf', ['pdf'], 'pdf', 'local', each((f, o) => pdfPageOps(f, 'rotate', o)));
  tool('pdf-delete', 'pdf', ['pdf'], 'pdf', 'local', each((f, o) => pdfPageOps(f, 'delete', o)));
  tool('pdf-extract', 'pdf', ['pdf'], 'pdf', 'local', each((f, o) => pdfPageOps(f, 'extract', o)));
  tool('pdf-reorder', 'pdf', ['pdf'], 'pdf', 'local', each((f, o) => pdfPageOps(f, 'reorder', o)));
  tool('pdf-pagenum', 'pdf', ['pdf'], 'pdf', 'local', each((f, o) => pdfPageOps(f, 'pagenum', o)));
  tool('pdf-watermark', 'pdf', ['pdf'], 'pdf', 'local', each((f, o) => pdfPageOps(f, 'watermark', o)));
  tool('pdf-txt', 'pdf', ['pdf'], 'txt', 'local', each(f => pdfToTextFile(f, 'txt')));
  tool('pdf-md', 'pdf', ['pdf'], 'md', 'local', each(f => pdfToTextFile(f, 'md')));

  // Office
  tool('word-pdf', 'office', ['docx'], 'pdf', 'local', each((f, o) => docxConvert(f, 'pdf', o)));
  tool('word-jpg', 'office', ['docx'], 'jpg', 'local', each((f, o) => docxConvert(f, 'jpg', o)));
  tool('word-png', 'office', ['docx'], 'png', 'local', each((f, o) => docxConvert(f, 'png', o)));
  tool('word-md', 'office', ['docx'], 'md', 'local', each((f, o) => docxConvert(f, 'md', o)));
  tool('word-html', 'office', ['docx'], 'html', 'local', each((f, o) => docxConvert(f, 'html', o)));
  tool('word-txt', 'office', ['docx'], 'txt', 'local', each((f, o) => docxConvert(f, 'txt', o)));
  tool('excel-csv', 'office', ['xlsx', 'xls', 'ods'], 'csv', 'local', each((f, o) => xlsxConvert(f, 'csv', o)));
  tool('excel-tsv', 'office', ['xlsx', 'xls', 'ods'], 'tsv', 'local', each((f, o) => xlsxConvert(f, 'tsv', o)));
  tool('excel-pdf', 'office', ['xlsx', 'xls', 'ods'], 'pdf', 'local', each((f, o) => xlsxConvert(f, 'pdf', o)));
  tool('excel-json', 'office', ['xlsx', 'xls', 'ods'], 'json', 'local', each((f, o) => xlsxConvert(f, 'json', o)));
  tool('excel-html', 'office', ['xlsx', 'xls', 'ods'], 'html', 'local', each((f, o) => xlsxConvert(f, 'html', o)));
  tool('ppt-pdf', 'office', ['pptx'], 'pdf', 'local', each((f, o) => pptxConvert(f, 'pdf', o)));
  tool('ppt-jpg', 'office', ['pptx'], 'jpg', 'local', each((f, o) => pptxConvert(f, 'jpg', o)));
  tool('ppt-png', 'office', ['pptx'], 'png', 'local', each((f, o) => pptxConvert(f, 'png', o)));
  tool('ppt-txt', 'office', ['pptx'], 'txt', 'local', each((f, o) => pptxConvert(f, 'txt', o)));
  tool('ppt-md', 'office', ['pptx'], 'md', 'local', each((f, o) => pptxConvert(f, 'md', o)));

  // 圖片
  const imgTool = (id, from, to) =>
    tool(id, 'image', from, to, 'local', each((f, o) => imageConvert(f, to, o)));
  imgTool('jpg-png', ['jpg', 'jpeg'], 'png');
  imgTool('png-jpg', ['png'], 'jpg');
  imgTool('png-webp', ['png'], 'webp');
  imgTool('jpg-webp', ['jpg', 'jpeg'], 'webp');
  imgTool('webp-jpg', ['webp'], 'jpg');
  imgTool('webp-png', ['webp'], 'png');
  imgTool('heic-jpg', ['heic', 'heif'], 'jpg');
  imgTool('heic-png', ['heic', 'heif'], 'png');
  imgTool('bmp-jpg', ['bmp'], 'jpg');
  imgTool('bmp-png', ['bmp'], 'png');
  imgTool('tiff-jpg', ['tif', 'tiff'], 'jpg');
  imgTool('tiff-png', ['tif', 'tiff'], 'png');
  imgTool('svg-png', ['svg'], 'png');
  imgTool('svg-jpg', ['svg'], 'jpg');
  imgTool('gif-png', ['gif'], 'png');
  imgTool('gif-jpg', ['gif'], 'jpg');
  imgTool('avif-jpg', ['avif'], 'jpg');
  imgTool('avif-png', ['avif'], 'png');
  imgTool('img-avif', ['jpg', 'jpeg', 'png', 'webp'], 'avif');
  imgTool('img-ico', IMG, 'ico');
  tool('img-edit', 'image', IMG, 'jpg', 'local',
    each((f, o) => imageConvert(f, (o && o.targetExt) || 'jpg', o)), { editable: true });
  tool('img-strip-exif', 'image', ['jpg', 'jpeg', 'png', 'webp'], 'jpg', 'local',
    each((f, o) => imageConvert(f, P.extOf(f.name) === 'jpeg' ? 'jpg' : P.extOf(f.name), o)));

  // 表格數據
  const dataTool = (id, from, to) =>
    tool(id, 'data', from, to, 'local', each((f, o) => dataConvert(f, to, o)));
  dataTool('csv-xlsx', ['csv'], 'xlsx');
  dataTool('tsv-xlsx', ['tsv'], 'xlsx');
  dataTool('csv-json', ['csv'], 'json');
  dataTool('tsv-json', ['tsv'], 'json');
  dataTool('json-xlsx', ['json'], 'xlsx');
  dataTool('json-csv', ['json'], 'csv');
  dataTool('csv-tsv', ['csv'], 'tsv');
  dataTool('tsv-csv', ['tsv'], 'csv');
  dataTool('json-xml', ['json'], 'xml');
  dataTool('xml-json', ['xml'], 'json');
  dataTool('json-yaml', ['json'], 'yaml');
  dataTool('yaml-json', ['yaml', 'yml'], 'json');
  dataTool('csv-yaml', ['csv'], 'yaml');
  dataTool('yaml-csv', ['yaml', 'yml'], 'csv');
  dataTool('csv-ods', ['csv'], 'ods');
  tool('data-clean', 'data', ['csv', 'tsv'], 'csv', 'local',
    each((f, o) => dataConvert(f, P.extOf(f.name), Object.assign({ dedupe: true, trim: true }, o))));

  // 文字 / 電子書
  const docTool = (id, from, to) =>
    tool(id, 'text', from, to, 'local', each((f, o) => textDocConvert(f, to, o)));
  docTool('md-pdf', ['md', 'markdown'], 'pdf');
  docTool('md-word', ['md', 'markdown'], 'docx');
  docTool('md-html', ['md', 'markdown'], 'html');
  docTool('md-epub', ['md', 'markdown'], 'epub');
  docTool('html-pdf', ['html', 'htm'], 'pdf');
  docTool('html-md', ['html', 'htm'], 'md');
  docTool('html-word', ['html', 'htm'], 'docx');
  docTool('txt-pdf', ['txt'], 'pdf');
  docTool('txt-word', ['txt'], 'docx');
  docTool('txt-epub', ['txt'], 'epub');
  tool('epub-txt', 'text', ['epub'], 'txt', 'local', each(f => epubToText(f, 'txt')));
  tool('epub-md', 'text', ['epub'], 'md', 'local', each(f => epubToText(f, 'md')));
  tool('text-s2t', 'text', ['txt', 'md', 'csv', 'srt'], 'txt', 'local', each((f, o) => textTool(f, 's2t', o)));
  tool('text-t2s', 'text', ['txt', 'md', 'csv', 'srt'], 'txt', 'local', each((f, o) => textTool(f, 't2s', o)));
  tool('text-encoding', 'text', ['txt', 'csv', 'md', 'srt', 'json'], 'txt', 'local', each((f, o) => textTool(f, 'encoding', o)));
  tool('file-hash', 'text', ['*'], 'txt', 'local', each((f, o) => textTool(f, 'hash', o)));

  // 影音（首次下載 FFmpeg 引擎）
  const mediaTool = (id, from, to) =>
    tool(id, 'media', from, to, 'download', each((f, o, prog) => mediaConvert(f, to, o, prog)));
  mediaTool('video-mp4', VIDEO, 'mp4');
  mediaTool('video-webm', VIDEO, 'webm');
  mediaTool('video-mkv', VIDEO, 'mkv');
  mediaTool('video-mov', VIDEO, 'mov');
  mediaTool('video-mp3', VIDEO, 'mp3');
  mediaTool('video-gif', VIDEO, 'gif');
  mediaTool('video-thumb', VIDEO, 'jpg');
  mediaTool('audio-mp3', AUDIO, 'mp3');
  mediaTool('audio-wav', AUDIO, 'wav');
  mediaTool('audio-m4a', AUDIO, 'm4a');
  mediaTool('audio-flac', AUDIO, 'flac');
  mediaTool('audio-ogg', AUDIO, 'ogg');
  tool('media-trim', 'media', VIDEO.concat(AUDIO), 'mp4', 'download',
    each((f, o, prog) => mediaConvert(f, AUDIO.includes(P.extOf(f.name)) ? 'mp3' : 'mp4', o, prog)));

  // 字幕
  const subTool = (id, from, to) =>
    tool(id, 'subtitle', from, to, 'local', each((f, o) => subtitleConvert(f, to, o)));
  subTool('srt-vtt', ['srt'], 'vtt');
  subTool('vtt-srt', ['vtt'], 'srt');
  subTool('srt-ass', ['srt'], 'ass');
  subTool('ass-srt', ['ass', 'ssa'], 'srt');
  subTool('srt-ttml', ['srt'], 'ttml');
  subTool('ttml-srt', ['ttml'], 'srt');
  subTool('vtt-ass', ['vtt'], 'ass');
  subTool('ass-vtt', ['ass', 'ssa'], 'vtt');
  tool('sub-txt', 'subtitle', SUB, 'txt', 'local', each((f, o) => subtitleConvert(f, 'txt', o)));
  tool('sub-offset', 'subtitle', SUB, 'srt', 'local',
    each((f, o) => subtitleConvert(f, ['ass', 'ssa'].includes(P.extOf(f.name)) ? 'ass' : P.extOf(f.name), o)));

  // 壓縮封存
  tool('zip-create', 'archive', ['*'], 'zip', 'local',
    (files, opts) => zipCreate(files, opts).then(r => [r]), { multi: true });
  tool('zip-extract', 'archive', ['zip'], '*', 'local', each(f => zipExtract(f)));
  tool('tar-create', 'archive', ['*'], 'tar', 'local',
    files => tarCreateTool(files).then(r => [r]), { multi: true });
  tool('tar-extract', 'archive', ['tar', 'tgz'], '*', 'local', each(f => tarExtract(f)));
  tool('gz-create', 'archive', ['*'], 'gz', 'local', each(f => gzipTool(f)));
  tool('gz-extract', 'archive', ['gz'], '*', 'local', each(f => gunzipTool(f)));

  // OCR（首次下載引擎）
  const ocrTool = (id, to) =>
    tool(id, 'ocr', ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'tif', 'tiff', 'heic', 'pdf'], to, 'download',
      each((f, o, prog) => ocrConvert(f, to, o, prog)));
  ocrTool('ocr-txt', 'txt');
  ocrTool('ocr-md', 'md');
  ocrTool('ocr-word', 'docx');
  ocrTool('ocr-pdf', 'pdf');

  function toolsForFile(file) {
    const ext = P.extOf(file.name);
    return TOOLS.filter(t => t.from.includes('*') || t.from.includes(ext));
  }
  async function convert(toolId, files, opts, onProgress) {
    const t = TOOLS.find(x => x.id === toolId);
    if (!t) throw new Error('搵唔到工具：' + toolId);
    if (!files || !files.length) throw new Error('未揀檔案');
    files.forEach(checkFile);
    const totalSize = files.reduce((a, f) => a + f.size, 0);
    if (totalSize > MAX_TOTAL) {
      throw new Error('成批檔案總大小超過 600MB，請分批處理或用桌面增強版');
    }
    let useFiles = files;
    let skipped = [];
    if (!t.multi && !t.from.includes('*')) {
      useFiles = files.filter(f => t.from.includes(P.extOf(f.name)));
      skipped = files.filter(f => !useFiles.includes(f));
      if (!useFiles.length) {
        throw new Error('揀嘅檔案格式唔適用於呢個工具，請揀啱轉法');
      }
    }
    const results = await t.run(useFiles, opts || {}, onProgress);
    if (skipped.length && results.length) {
      const msg = '已略過唔適用檔案：' + skipped.map(f => f.name).join('、');
      results.forEach(r => { r.note = (r.note ? r.note + '；' : '') + msg; });
    }
    return results;
  }
  async function zipResults(results, zipName) {
    const JSZip = await lib.jszip();
    const zip = new JSZip();
    const used = {};
    results.forEach(r => {
      let name = r.name;
      if (used[name]) { used[name]++; name = P.baseOf(name) + '-' + used[name] + '.' + P.extOf(name); }
      else used[name] = 1;
      zip.file(name, r.blob);
    });
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    return out(zipName || 'convertbridge-output.zip', blob, results.length + ' 個檔案');
  }

  global.CB = {
    TOOLS, toolsForFile, convert, zipResults, previewTable,
    MAX_FILE, _lib: lib, _decodeImage: decodeImage, _htmlToDocxBlob: htmlToDocxBlob
  };
})(window);
