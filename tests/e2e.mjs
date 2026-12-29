/* 萬轉通 ConvertBridge HK — 瀏覽器真檔 E2E 測試 + 截圖
   用法：node tests/e2e.mjs [baseUrl] [screenshotDir]
   需要 playwright-core 同 Chromium（CHROME_PATH 環境變數可指定） */
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const shotDir = process.argv[3] || path.join(root, 'tests', 'screenshots');
fs.mkdirSync(shotDir, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm' };
let server = null;
let baseUrl = process.argv[2];
if (!baseUrl) {
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/') p = '/index.html';
    const file = path.join(root, p);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  baseUrl = 'http://127.0.0.1:' + server.address().port;
}
console.log('測試站：', baseUrl);

const mp4Path = process.env.SAMPLE_MP4 || '';
const mp4B64 = mp4Path && fs.existsSync(mp4Path) ? fs.readFileSync(mp4Path).toString('base64') : '';
const avifPath = process.env.SAMPLE_AVIF || '';
const avifB64 = avifPath && fs.existsSync(avifPath) ? fs.readFileSync(avifPath).toString('base64') : '';

const launchArgs = ['--no-sandbox'];
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
if (proxy) {
  try { launchArgs.push('--proxy-server=' + new URL(proxy).host); } catch (e) { /* ignore */ }
}
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: launchArgs
});
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: process.env.ENGINES_DIR ? 'block' : 'allow' });
const page = await context.newPage();
// 測試環境 CDN 可能俾 proxy 擋：如有本地引擎快取就攔截供應（驗證引擎本身，CDN 可達性另用 curl 核實）
if (process.env.ENGINES_DIR) {
  await context.route(/cdn\.jsdelivr\.net|tessdata\.projectnaptha\.com/, async route => {
    const url = new URL(route.request().url());
    let name = path.basename(url.pathname);
    if (name === 'index.js' && url.pathname.includes('@ffmpeg/util')) name = 'util.js';
    if (name === 'ffmpeg-core.js' && url.pathname.includes('/esm/')) name = 'ffmpeg-core-esm.js';
    const local = path.join(process.env.ENGINES_DIR, name);
    if (fs.existsSync(local)) {
      const type = name.endsWith('.wasm') ? 'application/wasm'
        : name.endsWith('.gz') ? 'application/gzip' : 'text/javascript';
      await route.fulfill({ status: 200, contentType: type, body: fs.readFileSync(local) });
    } else {
      console.log('引擎快取缺：', url.pathname);
      await route.abort();
    }
  });
}
const consoleErrors = [];
page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', e => consoleErrors.push('pageerror: ' + e.message));
await page.goto(baseUrl + '/index.html', { waitUntil: 'networkidle' });

const results = await page.evaluate(async ({ mp4B64, avifB64 }) => {
  const out = [];
  const check = (name, cond, extra) => out.push({ name, pass: !!cond, extra: extra || '' });
  const F = (name, content, type) => new File([content], name, { type: type || '' });
  const conv = async (tool, files, opts) => window.CB.convert(tool, files, opts || {});
  const text = async r => await r[0].blob.text();
  const magic = async (r, bytes) => {
    const b = new Uint8Array(await r[0].blob.arrayBuffer());
    return bytes.every((v, i) => b[i] === v);
  };

  // --- 圖片樣本 ---
  const canvas = document.createElement('canvas');
  canvas.width = 320; canvas.height = 200;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 320, 200);
  grad.addColorStop(0, '#f2a93b'); grad.addColorStop(1, '#8a4f00');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 320, 200);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 42px sans-serif';
  ctx.fillText('Hello HK', 40, 110);
  const pngBlob = await new Promise(r => canvas.toBlob(r, 'image/png'));
  const pngFile = F('sample.png', pngBlob, 'image/png');

  let r = await conv('png-jpg', [pngFile]);
  check('PNG→JPG', await magic(r, [0xFF, 0xD8]));
  const jpgFile = F('sample.jpg', r[0].blob, 'image/jpeg');
  r = await conv('jpg-png', [jpgFile]);
  check('JPG→PNG', await magic(r, [0x89, 0x50, 0x4E, 0x47]));
  r = await conv('png-webp', [pngFile]);
  check('PNG→WEBP', r[0].blob.type === 'image/webp');
  const webpFile = F('sample.webp', r[0].blob, 'image/webp');
  r = await conv('webp-jpg', [webpFile]);
  check('WEBP→JPG', await magic(r, [0xFF, 0xD8]));
  r = await conv('webp-png', [webpFile]);
  check('WEBP→PNG', await magic(r, [0x89, 0x50]));
  r = await conv('jpg-webp', [jpgFile]);
  check('JPG→WEBP', r[0].blob.type === 'image/webp');
  try {
    r = await conv('img-avif', [pngFile]);
    check('PNG→AVIF', r[0].blob.type === 'image/avif', r[0].blob.type);
  } catch (e) { check('PNG→AVIF（瀏覽器唔支援時誠實報錯）', /唔支援/.test(e.message), e.message); }
  r = await conv('img-ico', [pngFile]);
  check('PNG→ICO', r[0].blob.size > 100);
  r = await conv('img-edit', [pngFile], { targetExt: 'jpg', maxWidth: 160, quality: 80 });
  check('圖片編輯縮細', r[0].note.includes('160×100'), r[0].note);
  r = await conv('img-strip-exif', [jpgFile]);
  check('移除 EXIF', await magic(r, [0xFF, 0xD8]));

  // BMP 手工生成
  const bmp = (() => {
    const w = 4, h = 4, rowSize = 16, dataSize = rowSize * h, fileSize = 54 + dataSize;
    const b = new Uint8Array(fileSize);
    const dv = new DataView(b.buffer);
    b[0] = 0x42; b[1] = 0x4D;
    dv.setUint32(2, fileSize, true); dv.setUint32(10, 54, true);
    dv.setUint32(14, 40, true); dv.setInt32(18, w, true); dv.setInt32(22, h, true);
    dv.setUint16(26, 1, true); dv.setUint16(28, 24, true);
    for (let i = 54; i < fileSize; i++) b[i] = 200;
    return b;
  })();
  r = await conv('bmp-jpg', [F('sample.bmp', bmp, 'image/bmp')]);
  check('BMP→JPG', await magic(r, [0xFF, 0xD8]));

  // SVG
  const svgFile = F('sample.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100" fill="#f2a93b"/><text x="20" y="60" font-size="28">SVG HK</text></svg>',
    'image/svg+xml');
  r = await conv('svg-png', [svgFile]);
  check('SVG→PNG', await magic(r, [0x89, 0x50]));
  r = await conv('svg-jpg', [svgFile]);
  check('SVG→JPG', await magic(r, [0xFF, 0xD8]));
  r = await conv('svg-pdf', [svgFile]);
  check('SVG→PDF', (await text(r)).startsWith('%PDF'));

  // TIFF（UTIF encode）
  await window.CB._lib.utif();
  const rgba = new Uint8Array(8 * 8 * 4).fill(180);
  const tiffBuf = window.UTIF.encodeImage(rgba, 8, 8);
  const tiffFile = F('sample.tiff', tiffBuf, 'image/tiff');
  r = await conv('tiff-jpg', [tiffFile]);
  check('TIFF→JPG', await magic(r, [0xFF, 0xD8]));
  r = await conv('tif-pdf', [tiffFile]);
  check('TIF→PDF', (await text(r)).startsWith('%PDF'));

  // --- PDF 樣本 ---
  const PDFLib = await window.CB._lib.pdfLib();
  async function makePdf(label) {
    const doc = await PDFLib.PDFDocument.create();
    const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
    for (let i = 1; i <= 2; i++) {
      const page = doc.addPage([595, 842]);
      page.drawText(label + ' page ' + i + ' Hello ConvertBridge', { x: 60, y: 760, size: 18, font });
    }
    return F(label + '.pdf', await doc.save(), 'application/pdf');
  }
  const pdfA = await makePdf('alpha');
  const pdfB = await makePdf('beta');
  r = await conv('img-pdf', [pngFile, jpgFile]);
  check('多張圖片→合併 PDF', (await text(r)).startsWith('%PDF'));
  r = await conv('pdf-merge', [pdfA, pdfB]);
  {
    const doc = await PDFLib.PDFDocument.load(await r[0].blob.arrayBuffer());
    check('PDF 合併 4 頁', doc.getPageCount() === 4);
  }
  const mergedFile = F('merged.pdf', r[0].blob, 'application/pdf');
  r = await conv('pdf-split', [mergedFile], { splitMode: 'each' });
  check('PDF 分頁 4 個檔', r.length === 4);
  r = await conv('pdf-split', [mergedFile], { splitMode: 'range', pageRange: '2-3' });
  check('PDF 抽頁範圍', r.length === 1);
  r = await conv('pdf-jpg', [pdfA]);
  check('PDF→JPG 2 頁', r.length === 2 && await magic(r, [0xFF, 0xD8]));
  r = await conv('pdf-png', [pdfA]);
  check('PDF→PNG', r.length === 2);
  r = await conv('pdf-webp', [pdfA]);
  check('PDF→WEBP', r[0].blob.type === 'image/webp');
  r = await conv('pdf-txt', [pdfA]);
  check('PDF→TXT 抽字', (await text(r)).includes('Hello ConvertBridge'));
  r = await conv('pdf-md', [pdfA]);
  check('PDF→Markdown', (await text(r)).includes('Hello'));
  r = await conv('pdf-word', [pdfA]);
  check('PDF→Word', await magic(r, [0x50, 0x4B])); // ZIP/DOCX
  r = await conv('pdf-pptx', [pdfA]);
  check('PDF→PowerPoint', await magic(r, [0x50, 0x4B]));
  r = await conv('pdf-compress', [pdfA], { compressMode: 'light' });
  check('PDF 壓縮輕量', (await text(r)).startsWith('%PDF'));
  r = await conv('pdf-compress', [pdfA], { compressMode: 'strong' });
  check('PDF 壓縮強力', (await text(r)).startsWith('%PDF'), r[0].note);
  r = await conv('pdf-rotate', [pdfA], { rotateDeg: 90, pageRange: '1' });
  {
    const doc = await PDFLib.PDFDocument.load(await r[0].blob.arrayBuffer());
    check('PDF 旋轉頁', doc.getPage(0).getRotation().angle === 90);
  }
  r = await conv('pdf-delete', [mergedFile], { pageRange: '2' });
  {
    const doc = await PDFLib.PDFDocument.load(await r[0].blob.arrayBuffer());
    check('PDF 刪頁', doc.getPageCount() === 3);
  }
  r = await conv('pdf-extract', [mergedFile], { pageRange: '1,4' });
  {
    const doc = await PDFLib.PDFDocument.load(await r[0].blob.arrayBuffer());
    check('PDF 抽頁', doc.getPageCount() === 2);
  }
  r = await conv('pdf-reorder', [pdfA], { pageRange: '2,1' });
  check('PDF 重排頁', (await text(r)).startsWith('%PDF'));
  r = await conv('pdf-pagenum', [pdfA]);
  check('PDF 加頁碼', (await text(r)).startsWith('%PDF'));
  r = await conv('pdf-watermark', [pdfA], { watermarkText: 'DRAFT' });
  check('PDF 加水印', (await text(r)).startsWith('%PDF'));

  // PDF 加密/解密（qpdf CDN）
  try {
    r = await conv('pdf-encrypt', [pdfA], { password: 'test1234' });
    const encFile = F('enc.pdf', r[0].blob, 'application/pdf');
    check('PDF 加密（qpdf）', (await text(r)).startsWith('%PDF'));
    r = await conv('pdf-decrypt', [encFile], { password: 'test1234' });
    const doc = await PDFLib.PDFDocument.load(await r[0].blob.arrayBuffer());
    check('PDF 解除密碼（qpdf）', doc.getPageCount() === 2);
  } catch (e) {
    check('PDF 加密/解密（qpdf）', false, e.message);
  }

  // --- Office 樣本 ---
  const docxLib = await window.CB._lib.docx();
  const docxDoc = new docxLib.Document({
    sections: [{ children: [
      new docxLib.Paragraph({ text: '標題測試', heading: docxLib.HeadingLevel.HEADING_1 }),
      new docxLib.Paragraph('呢度係 Word 內容 Hello Word。')
    ] }]
  });
  const docxFile = F('sample.docx', await docxLib.Packer.toBlob(docxDoc));
  r = await conv('word-md', [docxFile]);
  check('Word→Markdown', (await text(r)).includes('Hello Word'));
  r = await conv('word-txt', [docxFile]);
  check('Word→TXT', (await text(r)).includes('Hello Word'));
  r = await conv('word-html', [docxFile]);
  check('Word→HTML', (await text(r)).includes('Hello Word'));
  r = await conv('word-pdf', [docxFile]);
  check('Word→PDF', (await text(r)).startsWith('%PDF'));
  r = await conv('word-jpg', [docxFile]);
  check('Word→圖片 JPG', r.length >= 1 && await magic(r, [0xFF, 0xD8]));
  r = await conv('word-png', [docxFile]);
  check('Word→圖片 PNG', r.length >= 1);

  const XLSX = await window.CB._lib.xlsx();
  const ws = XLSX.utils.aoa_to_sheet([['姓名', '分數'], ['陳大文', 90], ['李小明', 85]]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '成績');
  const xlsxFile = F('sample.xlsx', XLSX.write(wb, { bookType: 'xlsx', type: 'array' }));
  r = await conv('excel-csv', [xlsxFile]);
  check('Excel→CSV', (await text(r)).includes('陳大文'));
  r = await conv('excel-json', [xlsxFile]);
  check('Excel→JSON', JSON.parse(await text(r))[0]['姓名'] === '陳大文');
  r = await conv('excel-pdf', [xlsxFile]);
  check('Excel→PDF', (await text(r)).startsWith('%PDF'));
  r = await conv('excel-tsv', [xlsxFile]);
  check('Excel→TSV', (await text(r)).includes('\t'));

  const PptxGenJS = await window.CB._lib.pptx();
  const pptx = new PptxGenJS();
  const slide = pptx.addSlide();
  slide.addText('投影片標題 Hello Slides', { x: 1, y: 1, w: 8, h: 1, fontSize: 32 });
  slide.addText('內容要點一', { x: 1, y: 2.5, w: 8, h: 1, fontSize: 20 });
  const pptxFile = F('sample.pptx', await pptx.write({ outputType: 'blob' }));
  r = await conv('ppt-txt', [pptxFile]);
  check('PowerPoint→TXT', (await text(r)).includes('Hello Slides'));
  r = await conv('ppt-pdf', [pptxFile]);
  check('PowerPoint→PDF', (await text(r)).startsWith('%PDF'));
  r = await conv('ppt-jpg', [pptxFile]);
  check('PowerPoint→圖片', r.length === 1 && await magic(r, [0xFF, 0xD8]));
  r = await conv('ppt-png', [pptxFile]);
  check('PowerPoint→PNG', r.length === 1);

  // --- 表格數據 ---
  const csvFile = F('data.csv', '姓名,分數\n陳大文,90\n李小明,85\n陳大文,90\n', 'text/csv');
  r = await conv('csv-xlsx', [csvFile]);
  check('CSV→Excel', await magic(r, [0x50, 0x4B]));
  r = await conv('csv-json', [csvFile]);
  check('CSV→JSON', JSON.parse(await text(r)).length === 3);
  r = await conv('csv-tsv', [csvFile]);
  check('CSV→TSV', (await text(r)).includes('\t'));
  r = await conv('data-clean', [csvFile], { dedupe: true, trim: true });
  check('表格清理去重', (await text(r)).trim().split('\n').length === 3);
  const jsonFile = F('data.json', JSON.stringify([{ 姓名: '陳大文', 分數: 90 }]), 'application/json');
  r = await conv('json-csv', [jsonFile]);
  check('JSON→CSV', (await text(r)).includes('陳大文'));
  r = await conv('json-xlsx', [jsonFile]);
  check('JSON→Excel', await magic(r, [0x50, 0x4B]));
  r = await conv('json-xml', [jsonFile]);
  check('JSON→XML', (await text(r)).includes('<姓名>陳大文</姓名>'));
  r = await conv('json-yaml', [jsonFile]);
  check('JSON→YAML', (await text(r)).includes('陳大文'));
  const xmlFile = F('data.xml', '<root><name>阿明</name><age>9</age></root>', 'application/xml');
  r = await conv('xml-json', [xmlFile]);
  check('XML→JSON', JSON.parse(await text(r)).root.name === '阿明');
  const yamlFile = F('data.yaml', '- name: 阿珍\n  score: 88\n', 'text/yaml');
  r = await conv('yaml-json', [yamlFile]);
  check('YAML→JSON', JSON.parse(await text(r))[0].name === '阿珍');
  r = await conv('yaml-csv', [yamlFile]);
  check('YAML→CSV', (await text(r)).includes('阿珍'));

  // --- Markdown / 文字 / EPUB ---
  const mdFile = F('note.md', '# 標題\n\n呢度係 **Markdown** 內容。\n\n- 項目一\n- 項目二\n', 'text/markdown');
  r = await conv('md-pdf', [mdFile]);
  check('Markdown→PDF', (await text(r)).startsWith('%PDF'));
  r = await conv('md-word', [mdFile]);
  check('Markdown→Word', await magic(r, [0x50, 0x4B]));
  r = await conv('md-html', [mdFile]);
  check('Markdown→HTML', (await text(r)).includes('<strong>Markdown</strong>'));
  r = await conv('md-epub', [mdFile]);
  check('Markdown→EPUB', await magic(r, [0x50, 0x4B]));
  const epubFile = F('note.epub', r[0].blob);
  r = await conv('epub-txt', [epubFile]);
  check('EPUB→TXT', (await text(r)).includes('Markdown'));
  const htmlFile = F('page.html', '<h1>標題</h1><p>Hello HTML</p>', 'text/html');
  r = await conv('html-pdf', [htmlFile]);
  check('HTML→PDF', (await text(r)).startsWith('%PDF'));
  r = await conv('html-md', [htmlFile]);
  check('HTML→Markdown', (await text(r)).includes('Hello HTML'));
  const txtFile = F('note.txt', '純文字內容 Hello Text', 'text/plain');
  r = await conv('txt-pdf', [txtFile]);
  check('TXT→PDF', (await text(r)).startsWith('%PDF'));
  r = await conv('txt-word', [txtFile]);
  check('TXT→Word', await magic(r, [0x50, 0x4B]));

  // 繁簡 / 編碼 / 雜湊
  r = await conv('text-s2t', [F('s.txt', '简体中文学习', 'text/plain')]);
  check('簡體轉繁體', (await text(r)).includes('簡體中文學習'), await text(r));
  r = await conv('text-t2s', [F('t.txt', '繁體中文學習', 'text/plain')]);
  check('繁體轉簡體', (await text(r)).includes('繁体中文学习'), await text(r));
  const big5Bytes = new Uint8Array([0xAD, 0xBB, 0xB4, 0xE4, 0x0A]); // 香港
  r = await conv('text-encoding', [F('big5.txt', big5Bytes)]);
  check('Big5 編碼修正', (await text(r)).includes('香港'), r[0].note);
  r = await conv('file-hash', [txtFile]);
  check('檔案雜湊', (await text(r)).includes('SHA-256:'));

  // --- 字幕 ---
  const srtFile = F('sub.srt', '1\n00:00:01,000 --> 00:00:03,000\n你好世界\n\n2\n00:00:04,000 --> 00:00:05,500\n第二句\n', 'text/plain');
  r = await conv('srt-vtt', [srtFile]);
  check('SRT→VTT', (await text(r)).startsWith('WEBVTT'));
  const vttFile = F('sub.vtt', r[0].blob);
  r = await conv('vtt-srt', [vttFile]);
  check('VTT→SRT', (await text(r)).includes('00:00:01,000'));
  r = await conv('srt-ass', [srtFile]);
  check('SRT→ASS', (await text(r)).includes('Dialogue:'));
  const assFile = F('sub.ass', r[0].blob);
  r = await conv('ass-srt', [assFile]);
  check('ASS→SRT', (await text(r)).includes('你好世界'));
  r = await conv('srt-ttml', [srtFile]);
  check('SRT→TTML', (await text(r)).includes('<tt'));
  const ttmlFile = F('sub.ttml', r[0].blob);
  r = await conv('ttml-srt', [ttmlFile]);
  check('TTML→SRT', (await text(r)).includes('你好世界'));
  r = await conv('sub-offset', [srtFile], { offsetSec: 2 });
  check('字幕偏移', (await text(r)).includes('00:00:03,000'));
  r = await conv('sub-txt', [srtFile]);
  check('字幕抽文字', (await text(r)).includes('你好世界'));

  // --- 壓縮封存 ---
  r = await conv('zip-create', [txtFile, csvFile]);
  check('建立 ZIP', await magic(r, [0x50, 0x4B]));
  const zipFile = F('archive.zip', r[0].blob);
  r = await conv('zip-extract', [zipFile]);
  check('解壓 ZIP', r.length === 2);
  r = await conv('tar-create', [txtFile]);
  check('建立 TAR', r[0].blob.size >= 1024);
  const tarFile = F('archive.tar', r[0].blob);
  r = await conv('tar-extract', [tarFile]);
  check('解壓 TAR', r.length === 1 && (await text(r)).includes('Hello Text'));
  r = await conv('gz-create', [txtFile]);
  check('GZIP 壓縮', await magic(r, [0x1F, 0x8B]));
  const gzFile = F('note.txt.gz', r[0].blob);
  r = await conv('gz-extract', [gzFile]);
  check('GZIP 解壓', (await text(r)).includes('Hello Text'));

  // --- 影音（FFmpeg CDN） ---
  // 生成 WAV 正弦波
  const wav = (() => {
    const rate = 8000, secs = 1, n = rate * secs;
    const buf = new ArrayBuffer(44 + n * 2);
    const dv = new DataView(buf);
    const wstr = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    wstr(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); wstr(8, 'WAVEfmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true);
    dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    wstr(36, 'data'); dv.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
      dv.setInt16(44 + i * 2, Math.sin(2 * Math.PI * 440 * i / rate) * 12000, true);
    }
    return buf;
  })();
  const wavFile = F('tone.wav', wav, 'audio/wav');
  try {
    r = await conv('audio-mp3', [wavFile]);
    check('WAV→MP3（FFmpeg）', r[0].blob.size > 500, r[0].note);
    const mp3File = F('tone.mp3', r[0].blob, 'audio/mpeg');
    r = await conv('audio-wav', [mp3File]);
    check('MP3→WAV（FFmpeg）', (await text(r)).startsWith('RIFF'));
    r = await conv('audio-flac', [wavFile]);
    check('WAV→FLAC（FFmpeg）', (await text(r)).startsWith('fLaC'));
    r = await conv('audio-ogg', [wavFile]);
    check('WAV→OGG（FFmpeg）', (await text(r)).startsWith('OggS'));
    r = await conv('audio-m4a', [wavFile]);
    check('WAV→M4A（FFmpeg）', r[0].blob.size > 500);
  } catch (e) { check('影音音訊轉換（FFmpeg）', false, e.message); }

  if (mp4B64) {
    const bytes = Uint8Array.from(atob(mp4B64), c => c.charCodeAt(0));
    const mp4File = F('sample.mp4', bytes, 'video/mp4');
    try {
      r = await conv('video-thumb', [mp4File]);
      check('MP4 抽封面（FFmpeg）', await magic(r, [0xFF, 0xD8]));
      r = await conv('video-mp3', [mp4File]);
      check('MP4 抽音軌 MP3（FFmpeg）', r[0].blob.size > 500);
      r = await conv('video-gif', [mp4File]);
      check('MP4→GIF（FFmpeg）', (await text(r)).startsWith('GIF'));
      r = await conv('video-webm', [mp4File]);
      check('MP4→WebM（FFmpeg）', r[0].blob.size > 1000, r[0].note);
      r = await conv('media-trim', [mp4File], { trimStart: '0', trimDuration: '1' });
      check('影片裁剪（FFmpeg）', r[0].blob.size > 1000);
    } catch (e) { check('影片轉換（FFmpeg）', false, e.message); }
  } else {
    check('影片轉換（FFmpeg）', false, '無 SAMPLE_MP4 樣本');
  }


  // --- 補充覆蓋 ---
  const gifBytes = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), c => c.charCodeAt(0));
  const gifFile = F('sample.gif', gifBytes, 'image/gif');
  r = await conv('gif-png', [gifFile]);
  check('GIF→PNG', await magic(r, [0x89, 0x50]));
  r = await conv('gif-jpg', [gifFile]);
  check('GIF→JPG', await magic(r, [0xFF, 0xD8]));
  r = await conv('bmp-png', [F('sample.bmp', bmp, 'image/bmp')]);
  check('BMP→PNG', await magic(r, [0x89, 0x50]));
  r = await conv('tiff-png', [tiffFile]);
  check('TIFF→PNG', await magic(r, [0x89, 0x50]));
  if (avifB64) {
    const avifBytes = Uint8Array.from(atob(avifB64), c => c.charCodeAt(0));
    const avifFile = F('sample.avif', avifBytes, 'image/avif');
    r = await conv('avif-jpg', [avifFile]);
    check('AVIF→JPG', await magic(r, [0xFF, 0xD8]));
    r = await conv('avif-png', [avifFile]);
    check('AVIF→PNG', await magic(r, [0x89, 0x50]));
  }
  r = await conv('excel-html', [xlsxFile]);
  check('Excel→HTML', (await text(r)).includes('陳大文'));
  r = await conv('ppt-md', [pptxFile]);
  check('PowerPoint→Markdown', (await text(r)).includes('Hello Slides'));
  r = await conv('tsv-xlsx', [F('data.tsv', '姓名\t分數\n陳大文\t90\n', 'text/tab-separated-values')]);
  check('TSV→Excel', await magic(r, [0x50, 0x4B]));
  r = await conv('tsv-json', [F('data.tsv', '姓名\t分數\n陳大文\t90\n')]);
  check('TSV→JSON', JSON.parse(await text(r))[0]['姓名'] === '陳大文');
  r = await conv('tsv-csv', [F('data.tsv', 'a\tb\n1\t2\n')]);
  check('TSV→CSV', (await text(r)).includes('a,b'));
  r = await conv('csv-yaml', [csvFile]);
  check('CSV→YAML', (await text(r)).includes('陳大文'));
  r = await conv('csv-ods', [csvFile]);
  check('CSV→ODS', await magic(r, [0x50, 0x4B]));
  r = await conv('html-word', [htmlFile]);
  check('HTML→Word', await magic(r, [0x50, 0x4B]));
  r = await conv('txt-epub', [txtFile]);
  check('TXT→EPUB', await magic(r, [0x50, 0x4B]));
  r = await conv('epub-md', [epubFile]);
  check('EPUB→Markdown', (await text(r)).includes('Markdown'));
  r = await conv('vtt-ass', [vttFile]);
  check('VTT→ASS', (await text(r)).includes('Dialogue:'));
  r = await conv('ass-vtt', [assFile]);
  check('ASS→VTT', (await text(r)).startsWith('WEBVTT'));
  if (mp4B64) {
    const bytes2 = Uint8Array.from(atob(mp4B64), c => c.charCodeAt(0));
    const mp4File2 = F('sample.mp4', bytes2, 'video/mp4');
    r = await conv('video-mp4', [mp4File2]);
    check('MP4→MP4 壓縮（FFmpeg）', r[0].blob.size > 1000, r[0].note);
    r = await conv('video-mkv', [mp4File2]);
    check('MP4→MKV（FFmpeg）', r[0].blob.size > 1000);
    r = await conv('video-mov', [mp4File2]);
    check('MP4→MOV（FFmpeg）', r[0].blob.size > 1000);
  }

  // --- OCR（Tesseract CDN，英文） ---
  try {
    const oc = document.createElement('canvas');
    oc.width = 800; oc.height = 220;
    const octx = oc.getContext('2d');
    octx.fillStyle = '#fff'; octx.fillRect(0, 0, 800, 220);
    octx.fillStyle = '#000'; octx.font = 'bold 72px sans-serif';
    octx.fillText('Hello OCR 123', 40, 130);
    const ocrPng = await new Promise(res => oc.toBlob(res, 'image/png'));
    r = await conv('ocr-txt', [F('ocr.png', ocrPng, 'image/png')], { ocrLang: 'eng' });
    const ocrText = await text(r);
    check('OCR 圖片→TXT（Tesseract）', /Hello/i.test(ocrText), ocrText.slice(0, 80));
    r = await conv('ocr-pdf', [F('ocr.png', ocrPng, 'image/png')], { ocrLang: 'eng' });
    check('OCR→可搜尋 PDF', (await text(r)).startsWith('%PDF'));
    r = await conv('ocr-md', [F('ocr.png', ocrPng, 'image/png')], { ocrLang: 'eng' });
    check('OCR→Markdown', /Hello/i.test(await text(r)));
    r = await conv('ocr-word', [F('ocr.png', ocrPng, 'image/png')], { ocrLang: 'eng' });
    check('OCR→Word', await magic(r, [0x50, 0x4B]));
  } catch (e) { check('OCR（Tesseract）', false, e.message); }

  return out;
}, { mp4B64, avifB64 });

let pass = 0, fail = 0;
results.forEach(r => {
  console.log((r.pass ? '✓' : '✗'), r.name, r.extra ? '(' + r.extra + ')' : '');
  r.pass ? pass++ : fail++;
});
console.log('\n真檔轉換測試：' + pass + ' 通過，' + fail + ' 失敗');

// UI 截圖：手機 / 平板 / 桌面
const sizes = [
  { name: 'mobile-390x844', width: 390, height: 844 },
  { name: 'tablet-820x1180', width: 820, height: 1180 },
  { name: 'desktop-1440x900', width: 1440, height: 900 }
];
for (const s of sizes) {
  await page.setViewportSize({ width: s.width, height: s.height });
  await page.goto(baseUrl + '/index.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  console.log(s.name, '橫向溢出 px:', overflow);
  if (overflow > 1) { fail++; console.log('✗', s.name, '有橫向溢出'); }
  await page.screenshot({ path: path.join(shotDir, s.name + '.png') });
}
// 手機：上載 CSV 後嘅轉換頁 + 工具頁 + 英文版
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(baseUrl + '/index.html', { waitUntil: 'networkidle' });
await page.setInputFiles('#fileInput', {
  name: '成績.csv', mimeType: 'text/csv',
  buffer: Buffer.from('姓名,分數\n陳大文,90\n李小明,85\n')
});
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(shotDir, 'mobile-file-selected.png'), fullPage: true });
await page.evaluate(() => window.CBApp.showView('tools'));
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(shotDir, 'mobile-tools.png') });
await page.selectOption('#langSelect', 'en');
await page.evaluate(() => window.CBApp.showView('convert'));
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(shotDir, 'mobile-english.png') });
const overflowEn = await page.evaluate(() =>
  document.documentElement.scrollWidth - document.documentElement.clientWidth);
console.log('英文版橫向溢出 px:', overflowEn);
if (overflowEn > 1) fail++;

const realErrors = consoleErrors.filter(e => !/favicon/.test(e));
console.log('Console errors:', realErrors.length ? realErrors : '無');
if (realErrors.length) fail++;

await browser.close();
if (server) server.close();
console.log(fail ? '\nE2E 有失敗項目' : '\nE2E 全部通過');
process.exit(fail ? 1 : 0);
