/* 萬轉通 ConvertBridge HK — 純函式模組（瀏覽器 + Node 測試共用）MIT */
(function (global) {
  'use strict';

  function extOf(name) {
    const m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : '';
  }
  function baseOf(name) {
    return String(name || 'file').replace(/\.[^.]+$/, '') || 'file';
  }
  function sanitizeName(name) {
    let n = String(name || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
    n = n.replace(/^\.+/, '');
    if (n.length > 120) {
      const m = n.match(/(\.[a-z0-9]{1,10})$/i);
      const ext = m ? m[1] : '';
      n = n.slice(0, 120 - ext.length) + ext;
    }
    return n || 'file';
  }
  function sanitizePath(path) {
    const parts = String(path || 'file').replace(/\\/g, '/').split('/')
      .map(p => p.trim()).filter(p => p && p !== '.' && p !== '..')
      .map(p => sanitizeName(p));
    return parts.length ? parts.join('/') : 'file';
  }
  function fmtBytes(n) {
    if (!isFinite(n)) return '-';
    const u = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i === 0 ? n : n.toFixed(1)) + ' ' + u[i];
  }

  /* ---------- CSV / TSV ---------- */
  function parseDelimited(text, delim) {
    const rows = [];
    let row = [], field = '', inQ = false;
    const s = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inQ) {
        if (c === '"') {
          if (s[i + 1] === '"') { field += '"'; i++; } else inQ = false;
        } else field += c;
      } else if (c === '"') inQ = true;
      else if (c === delim) { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else field += c;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(r => r.length > 1 || (r[0] !== undefined && r[0] !== ''));
  }
  function toDelimited(rows, delim) {
    return rows.map(r => r.map(v => {
      let s = v === null || v === undefined ? '' : String(v);
      // CSV 公式注入防護：危險前綴加單引號（純數字負數除外）
      if (/^[=+@\t\r]/.test(s) || (/^-/.test(s) && !/^-\d+(\.\d+)?$/.test(s.trim()))) s = "'" + s;
      return /["\n]/.test(s) || s.includes(delim) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(delim)).join('\r\n') + '\r\n';
  }
  function rowsToObjects(rows) {
    if (!rows.length) return [];
    const head = rows[0].map((h, i) => String(h || ('col' + (i + 1))).trim() || ('col' + (i + 1)));
    return rows.slice(1).map(r => {
      const o = {};
      head.forEach((h, i) => { o[h] = r[i] === undefined ? '' : r[i]; });
      return o;
    });
  }
  function objectsToRows(objs) {
    if (!Array.isArray(objs) || !objs.length) return [];
    const keys = [];
    objs.forEach(o => Object.keys(o || {}).forEach(k => { if (!keys.includes(k)) keys.push(k); }));
    return [keys].concat(objs.map(o => keys.map(k => (o && o[k] !== undefined) ? o[k] : '')));
  }
  function cleanRows(rows, opts) {
    opts = opts || {};
    let out = rows.map(r => r.map(v => (typeof v === 'string' && opts.trim !== false) ? v.trim() : v));
    if (opts.dropEmpty !== false) out = out.filter(r => r.some(v => String(v).trim() !== ''));
    if (opts.dedupe) {
      const seen = new Set(); const keep = [];
      out.forEach((r, i) => {
        if (i === 0) { keep.push(r); return; }
        const k = JSON.stringify(r);
        if (!seen.has(k)) { seen.add(k); keep.push(r); }
      });
      out = keep;
    }
    return out;
  }

  /* ---------- XML <-> JSON（簡單元素/文字/屬性） ---------- */
  function xmlEscape(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function xmlTagName(name) {
    let n = String(name || 'item').replace(/[^A-Za-z0-9_\-.:\u4e00-\u9fff]/g, '_');
    if (!/^[A-Za-z_\u4e00-\u9fff]/.test(n)) n = '_' + n;
    return n;
  }
  function jsonToXml(obj, rootName) {
    rootName = xmlTagName(rootName || 'root');
    function build(name, val, indent) {
      const pad = '  '.repeat(indent);
      if (Array.isArray(val)) return val.map(v => build(name, v, indent)).join('\n');
      if (val === null || val === undefined) return pad + '<' + name + '/>';
      if (typeof val !== 'object') return pad + '<' + name + '>' + xmlEscape(val) + '</' + name + '>';
      const attrs = [], children = [];
      Object.keys(val).forEach(k => {
        if (k.startsWith('@')) attrs.push(' ' + xmlTagName(k.slice(1)) + '="' + xmlEscape(val[k]) + '"');
        else if (k === '#text') children.push(pad + '  ' + xmlEscape(val[k]));
        else children.push(build(xmlTagName(k), val[k], indent + 1));
      });
      if (!children.length) return pad + '<' + name + attrs.join('') + '/>';
      return pad + '<' + name + attrs.join('') + '>\n' + children.join('\n') + '\n' + pad + '</' + name + '>';
    }
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + build(rootName, obj, 0) + '\n';
  }
  function xmlToJson(xmlText) {
    // 唔用 DOMParser（Node 測試共用）：簡單遞迴解析，唔支援 DTD/外部實體（保安）
    const s = String(xmlText).replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!DOCTYPE[^>]*>/gi, '');
    let pos = 0;
    function parseNodes(endTag, depth) {
      if ((depth || 0) > 100) throw new Error('XML 巢狀太深，已拒絕處理');
      const result = {};
      let text = '';
      while (pos < s.length) {
        if (s.startsWith('</', pos)) {
          const end = s.indexOf('>', pos);
          const tag = s.slice(pos + 2, end).trim();
          pos = end + 1;
          if (tag === endTag) break;
          continue;
        }
        if (s[pos] === '<') {
          const end = s.indexOf('>', pos);
          if (end < 0) break;
          let inside = s.slice(pos + 1, end);
          const selfClose = inside.endsWith('/');
          if (selfClose) inside = inside.slice(0, -1);
          const m = inside.match(/^([^\s]+)([\s\S]*)$/);
          const tag = m[1];
          const attrStr = m[2] || '';
          pos = end + 1;
          const node = {};
          const attrRe = /([^\s=]+)="([^"]*)"|([^\s=]+)='([^']*)'/g;
          let am;
          while ((am = attrRe.exec(attrStr))) node['@' + (am[1] || am[3])] = decodeEntities(am[2] || am[4] || '');
          let value;
          if (selfClose) value = Object.keys(node).length ? node : '';
          else {
            const child = parseNodes(tag, (depth || 0) + 1);
            if (typeof child === 'string') {
              value = Object.keys(node).length ? Object.assign(node, child ? { '#text': child } : {}) : child;
            } else value = Object.assign(node, child);
          }
          if (result[tag] === undefined) result[tag] = value;
          else if (Array.isArray(result[tag])) result[tag].push(value);
          else result[tag] = [result[tag], value];
        } else {
          const next = s.indexOf('<', pos);
          text += s.slice(pos, next < 0 ? s.length : next);
          pos = next < 0 ? s.length : next;
        }
      }
      const t = decodeEntities(text).trim();
      if (!Object.keys(result).length) return t;
      if (t) result['#text'] = t;
      return result;
    }
    function decodeEntities(t) {
      return String(t).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
        .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCodePoint(parseInt(n, 16)))
        .replace(/&amp;/g, '&');
    }
    return parseNodes(null);
  }

  /* ---------- 字幕 SRT / VTT / ASS / TTML ---------- */
  function parseTime(t) {
    t = String(t).trim().replace(',', '.');
    const m = t.match(/(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?/);
    if (!m) return 0;
    return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + (+((m[4] || '0').padEnd(3, '0'))) / 1000;
  }
  function fmtTime(sec, style) {
    sec = Math.max(0, sec);
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = Math.floor(sec % 60);
    const ms = Math.round((sec - Math.floor(sec)) * 1000);
    const p = (n, l) => String(n).padStart(l || 2, '0');
    if (style === 'ass') return h + ':' + p(m) + ':' + p(s) + '.' + p(Math.floor(ms / 10));
    const sep = style === 'srt' ? ',' : '.';
    return p(h) + ':' + p(m) + ':' + p(s) + sep + p(ms, 3);
  }
  function parseSubtitles(text, ext) {
    const s = String(text).replace(/^\uFEFF/, '');
    const cues = [];
    if (ext === 'ass' || ext === 'ssa' || /\[Events\]/.test(s)) {
      s.split(/\r?\n/).forEach(line => {
        if (!/^Dialogue:/i.test(line)) return;
        const parts = line.slice(9).split(',');
        if (parts.length < 10) return;
        const start = parseTime(parts[1]), end = parseTime(parts[2]);
        const txt = parts.slice(9).join(',').replace(/\{[^}]*\}/g, '').replace(/\\N/g, '\n').replace(/\\h/g, ' ').trim();
        if (txt) cues.push({ start, end, text: txt });
      });
      return cues;
    }
    if (ext === 'ttml' || ext === 'xml' || /<tt[\s>]/.test(s)) {
      const re = /<p[^>]*\bbegin="([^"]+)"[^>]*\bend="([^"]+)"[^>]*>([\s\S]*?)<\/p>/g;
      let m;
      while ((m = re.exec(s))) {
        const txt = m[3].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
          .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
        if (txt) cues.push({ start: parseTime(m[1]), end: parseTime(m[2]), text: txt });
      }
      return cues;
    }
    // SRT / VTT
    const blocks = s.replace(/\r\n/g, '\n').split(/\n\n+/);
    blocks.forEach(b => {
      const lines = b.split('\n').filter(l => l.trim() !== '');
      const ti = lines.findIndex(l => l.includes('-->'));
      if (ti < 0) return;
      const [a, b2] = lines[ti].split('-->');
      const txt = lines.slice(ti + 1).join('\n').replace(/<[^>]+>/g, '').trim();
      if (txt) cues.push({ start: parseTime(a), end: parseTime(b2.trim().split(/\s/)[0]), text: txt });
    });
    return cues;
  }
  function formatSubtitles(cues, ext) {
    if (ext === 'vtt') {
      return 'WEBVTT\n\n' + cues.map(c =>
        fmtTime(c.start, 'vtt') + ' --> ' + fmtTime(c.end, 'vtt') + '\n' + c.text).join('\n\n') + '\n';
    }
    if (ext === 'ass') {
      const head = '[Script Info]\nTitle: ConvertBridge HK\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\n\n' +
        '[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n' +
        'Style: Default,Arial,28,&H00FFFFFF,&H0000FFFF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,2,1,2,20,20,30,1\n\n' +
        '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n';
      return head + cues.map(c =>
        'Dialogue: 0,' + fmtTime(c.start, 'ass') + ',' + fmtTime(c.end, 'ass') +
        ',Default,,0,0,0,,' + c.text.replace(/\n/g, '\\N')).join('\n') + '\n';
    }
    if (ext === 'ttml') {
      const body = cues.map(c =>
        '      <p begin="' + fmtTime(c.start, 'vtt') + '" end="' + fmtTime(c.end, 'vtt') + '">' +
        xmlEscape(c.text).replace(/\n/g, '<br/>') + '</p>').join('\n');
      return '<?xml version="1.0" encoding="UTF-8"?>\n<tt xmlns="http://www.w3.org/ns/ttml" xml:lang="zh-Hant">\n  <body>\n    <div>\n' +
        body + '\n    </div>\n  </body>\n</tt>\n';
    }
    return cues.map((c, i) =>
      (i + 1) + '\n' + fmtTime(c.start, 'srt') + ' --> ' + fmtTime(c.end, 'srt') + '\n' + c.text).join('\n\n') + '\n';
  }
  function offsetCues(cues, seconds) {
    return cues.filter(c => c.end + seconds > 0).map(c => ({
      start: Math.max(0, c.start + seconds),
      end: Math.max(0.01, c.end + seconds),
      text: c.text
    })).filter(c => c.end > c.start);
  }

  /* ---------- TAR（ustar） ---------- */
  function tarCreate(files) {
    // files: [{name, data:Uint8Array}]
    const blocks = [];
    const enc = new TextEncoder();
    const truncBytes = (str, max) => {
      let b = enc.encode(str);
      if (b.length <= max) return b;
      b = b.slice(0, max);
      // 唔好切斷 UTF-8 多位元組字元
      while (b.length && (b[b.length - 1] & 0xC0) === 0x80) b = b.slice(0, -1);
      if (b.length && b[b.length - 1] >= 0xC0) b = b.slice(0, -1);
      return b;
    };
    files.forEach(f => {
      const header = new Uint8Array(512);
      let name = f.name, prefix = '';
      if (enc.encode(name).length > 100) {
        const cut = name.lastIndexOf('/');
        if (cut > 0 && enc.encode(name.slice(cut + 1)).length <= 100 &&
            enc.encode(name.slice(0, cut)).length <= 155) {
          prefix = name.slice(0, cut); name = name.slice(cut + 1);
        }
      }
      header.set(truncBytes(name, 100), 0);
      if (prefix) header.set(truncBytes(prefix, 155), 345);
      const put = (str, off, len) => header.set(enc.encode(String(str).padStart(len - 1, '0') + '\0'), off);
      put('644', 100, 8); put('0', 108, 8); put('0', 116, 8);
      put(f.data.length.toString(8), 124, 12);
      put(Math.floor(Date.now() / 1000).toString(8), 136, 12);
      header.fill(0x20, 148, 156);
      header[156] = 0x30; // '0'
      header.set(enc.encode('ustar\0'), 257);
      header.set(enc.encode('00'), 263);
      let sum = 0;
      header.forEach(b => { sum += b; });
      header.set(enc.encode(sum.toString(8).padStart(6, '0') + '\0 '), 148);
      blocks.push(header);
      blocks.push(f.data);
      const pad = (512 - (f.data.length % 512)) % 512;
      if (pad) blocks.push(new Uint8Array(pad));
    });
    blocks.push(new Uint8Array(1024));
    const total = blocks.reduce((a, b) => a + b.length, 0);
    const out = new Uint8Array(total);
    let off = 0;
    blocks.forEach(b => { out.set(b, off); off += b.length; });
    return out;
  }
  function tarParse(bytes) {
    const files = [];
    const dec = new TextDecoder();
    let off = 0;
    while (off + 512 <= bytes.length) {
      const header = bytes.subarray(off, off + 512);
      if (header.every(b => b === 0)) break;
      const name = dec.decode(header.subarray(0, 100)).replace(/\0.*$/, '');
      const prefix = dec.decode(header.subarray(345, 500)).replace(/\0.*$/, '');
      const size = parseInt(dec.decode(header.subarray(124, 136)).replace(/[^0-7]/g, '') || '0', 8);
      const type = String.fromCharCode(header[156] || 0x30);
      off += 512;
      if (type === '0' || type === '\0') {
        files.push({ name: (prefix ? prefix + '/' : '') + name, data: bytes.slice(off, off + size) });
      }
      off += Math.ceil(size / 512) * 512;
    }
    return files;
  }
  function isSafeArchivePath(name) {
    const n = String(name).replace(/\\/g, '/');
    return !!n && !n.startsWith('/') && !/^[a-zA-Z]:/.test(n) &&
      !n.split('/').includes('..');
  }

  /* ---------- ICO（PNG-in-ICO） ---------- */
  function icoFromPng(pngBytes, width, height) {
    const out = new Uint8Array(6 + 16 + pngBytes.length);
    const dv = new DataView(out.buffer);
    dv.setUint16(0, 0, true); dv.setUint16(2, 1, true); dv.setUint16(4, 1, true);
    out[6] = width >= 256 ? 0 : width;
    out[7] = height >= 256 ? 0 : height;
    dv.setUint16(10, 1, true); dv.setUint16(12, 32, true);
    dv.setUint32(14, pngBytes.length, true); dv.setUint32(18, 22, true);
    out.set(pngBytes, 22);
    return out;
  }

  /* ---------- 編碼偵測 ---------- */
  function decodeText(bytes, encoding) {
    const enc = encoding && encoding !== 'auto' ? encoding : detectEncoding(bytes);
    try {
      return { text: new TextDecoder(enc).decode(bytes), encoding: enc };
    } catch (e) {
      return { text: new TextDecoder('utf-8').decode(bytes), encoding: 'utf-8' };
    }
  }
  function detectEncoding(bytes) {
    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return 'utf-8';
    if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) return 'utf-16le';
    if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) return 'utf-16be';
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return 'utf-8';
    } catch (e) { /* fall through */ }
    // Big5 與 GB18030 都試，用常見字評分揀較合理嗰個
    const score = (enc) => {
      try {
        const t = new TextDecoder(enc).decode(bytes);
        const bad = (t.match(/\uFFFD/g) || []).length;
        const common = (t.match(/[的一是了人我有他這中大來上國個到說們為子和地出道也時年得就那要下以生會自著去之過家學對可她裡後小么心多天而能好都然沒日於起還發成事只作當想看文無開手十用主行方又如前所本見經頭面公同三已老從動兩長知民樣現分將外但身些與高意進把法此好國香港]/g) || []).length;
        return common - bad * 5;
      } catch (e) { return -Infinity; }
    };
    return score('big5') >= score('gb18030') ? 'big5' : 'gb18030';
  }

  /* ---------- 頁面範圍 ---------- */
  function parsePageRange(str, total) {
    if (!str || !String(str).trim()) return Array.from({ length: total }, (_, i) => i);
    const out = [];
    String(str).split(',').forEach(part => {
      const m = part.trim().match(/^(\d+)?\s*-\s*(\d+)?$/) || part.trim().match(/^(\d+)$/);
      if (!m || (m.length === 3 && !m[1] && !m[2])) {
        throw new Error('頁面範圍無效：「' + part.trim() + '」，請用例如 1-3,5');
      }
      let a, b;
      if (m.length === 2) { a = b = +m[1]; }
      else { a = m[1] ? +m[1] : 1; b = m[2] ? +m[2] : total; }
      const step = a <= b ? 1 : -1;
      for (let p = a; step > 0 ? p <= b : p >= b; p += step) {
        if (p >= 1 && p <= total && !out.includes(p - 1)) out.push(p - 1);
      }
    });
    return out;
  }

  async function sha256Hex(bytes) {
    const buf = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  async function hashHex(algo, bytes) {
    const buf = await crypto.subtle.digest(algo, bytes);
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  const api = {
    extOf, baseOf, sanitizeName, sanitizePath, fmtBytes,
    parseDelimited, toDelimited, rowsToObjects, objectsToRows, cleanRows,
    xmlEscape, jsonToXml, xmlToJson,
    parseSubtitles, formatSubtitles, offsetCues, parseTime, fmtTime,
    tarCreate, tarParse, isSafeArchivePath, icoFromPng,
    decodeText, detectEncoding, parsePageRange, sha256Hex, hashHex
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.CBPure = api;
})(typeof window !== 'undefined' ? window : globalThis);
