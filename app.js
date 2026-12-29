/* 萬轉通 ConvertBridge HK — 介面邏輯 MIT */
(function () {
  'use strict';
  const P = window.CBPure;
  const VERSION = '1.0.0';
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));

  function safeParse(key, fallback) {
    try {
      const v = JSON.parse(localStorage.getItem(key) || 'null');
      return v === null || v === undefined ? fallback : v;
    } catch (e) { return fallback; }
  }
  const settings = Object.assign({
    lang: 'zh-Hant', mode: 'general', font: 'std',
    contrast: false, reduceMotion: false
  }, safeParse('cb-settings', {}));
  if (!['zh-Hant', 'zh-Hans', 'en'].includes(settings.lang)) settings.lang = 'zh-Hant';
  if (!['general', 'advanced'].includes(settings.mode)) settings.mode = 'general';
  if (!['std', 'large', 'xl'].includes(settings.font)) settings.font = 'std';
  let aiSlots = safeParse('cb-ai-slots', []);
  if (!Array.isArray(aiSlots)) aiSlots = [];
  while (aiSlots.length < 5) aiSlots.push({ name: '', endpoint: '', key: '', model: '' });

  let files = [];
  let selectedTool = null;
  let jobs = [];
  let jobSeq = 0;
  let queueRunning = false;
  let queuePaused = false;

  function t(key) {
    const dict = window.CBI18N[settings.lang] || window.CBI18N['zh-Hant'];
    return dict[key] || window.CBI18N['zh-Hant'][key] || key;
  }
  function saveSettings() { localStorage.setItem('cb-settings', JSON.stringify(settings)); }
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => { el.hidden = true; }, 3600);
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------- 工具名稱 ---------- */
  const FMT_NAME = {
    pdf: 'PDF', docx: 'Word', xlsx: 'Excel', pptx: 'PowerPoint', jpg: 'JPG', jpeg: 'JPG',
    png: 'PNG', webp: 'WEBP', avif: 'AVIF', heic: 'HEIC', heif: 'HEIC', bmp: 'BMP',
    tif: 'TIFF', tiff: 'TIFF', svg: 'SVG', gif: 'GIF', ico: 'ICO', csv: 'CSV', tsv: 'TSV',
    json: 'JSON', xml: 'XML', yaml: 'YAML', yml: 'YAML', md: 'Markdown', html: 'HTML',
    txt: 'TXT', epub: 'EPUB', mp4: 'MP4', webm: 'WebM', mkv: 'MKV', mov: 'MOV',
    mp3: 'MP3', wav: 'WAV', m4a: 'M4A', aac: 'AAC', flac: 'FLAC', ogg: 'OGG',
    srt: 'SRT', vtt: 'VTT', ass: 'ASS', ttml: 'TTML', zip: 'ZIP', tar: 'TAR', gz: 'GZ',
    ods: 'ODS', xls: 'Excel'
  };
  function toolName(tool) {
    const key = 'tool_' + tool.id.replace(/-/g, '_');
    const dict = window.CBI18N[settings.lang];
    if (dict[key]) return dict[key];
    const from = tool.from.filter(f => f !== '*').slice(0, 2)
      .map(f => FMT_NAME[f] || f.toUpperCase()).join('/');
    const to = FMT_NAME[tool.to] || String(tool.to).toUpperCase();
    return (from || t('selectedFiles')) + ' → ' + to;
  }
  function engineTag(tool) {
    const cls = tool.engine === 'download' ? 'engine-tag download' : 'engine-tag';
    const label = tool.engine === 'download' ? t('engineDownload') : t('engineLocal');
    const desc = tool.engine === 'download' ? t('engineDownloadDesc') : t('engineLocalDesc');
    return '<span class="' + cls + '" title="' + esc(desc) + '">' + esc(label) + '</span>';
  }
  function toolCard(tool) {
    const btn = document.createElement('button');
    btn.className = 'tool-card' + (selectedTool === tool.id ? ' selected' : '');
    btn.dataset.tool = tool.id;
    btn.setAttribute('aria-pressed', selectedTool === tool.id ? 'true' : 'false');
    btn.innerHTML = '<span class="tool-name">' + esc(toolName(tool)) + '</span>' + engineTag(tool);
    btn.addEventListener('click', () => selectTool(tool.id, true));
    return btn;
  }

  /* ---------- 語言 / 設定 ---------- */
  function applyI18n() {
    document.documentElement.lang = settings.lang;
    $$('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    $$('[data-i18n-aria]').forEach(el => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
    document.title = t('appName') + ' ' + t('appSub') + ' — ' + t('tagline');
    $$('[data-i18n-placeholder]').forEach(el => { el.placeholder = t(el.dataset.i18nPlaceholder); });
    $('#langSelect').value = settings.lang;
    $('#modeSelect').value = settings.mode;
    $('#fontSelect').value = settings.font;
    $('#contrastToggle').checked = settings.contrast;
    $('#motionToggle').checked = settings.reduceMotion;
    document.body.classList.toggle('font-large', settings.font === 'large');
    document.body.classList.toggle('font-xl', settings.font === 'xl');
    document.body.classList.toggle('contrast', settings.contrast);
    document.body.classList.toggle('reduce-motion', settings.reduceMotion);
    document.body.classList.toggle('mode-general', settings.mode === 'general');
    $('#termsBody').textContent = t('terms');
    $('#aboutLine').textContent = t('aboutLine').replace('{version}', VERSION);
    renderHelp();
    renderRecipes();
    renderCatalog($('#toolSearch').value || '');
    renderToolChoices();
    renderJobs();
    renderAiSlots();
  }
  function renderHelp() {
    const cats = ['pdf', 'office', 'image', 'data', 'media', 'subtitle', 'archive', 'text', 'ocr'];
    const counts = cats.map(c =>
      '<li><strong>' + esc(t('cat_' + c)) + '</strong>：' +
      window.CB.TOOLS.filter(x => x.cat === c).length + '</li>').join('');
    $('#helpBody').innerHTML =
      '<p>' + esc(t('tagline')) + '</p><ul>' + counts + '</ul>' +
      '<p class="hint">' + esc(t('engineLocalDesc')) + '；' + esc(t('engineDownloadDesc')) + '。</p>' +
      '<p class="hint">' + esc(t('checkOutput')) + '</p>';
  }

  /* ---------- 分頁 ---------- */
  function showView(name) {
    ['convert', 'tools', 'queue', 'settings', 'help'].forEach(v => {
      $('#view-' + v).hidden = v !== name;
    });
    $$('.tab').forEach(tab => {
      const active = tab.dataset.view === name;
      tab.classList.toggle('active', active);
      if (active) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
    window.scrollTo({ top: 0 });
  }
  $$('.tab').forEach(tab => tab.addEventListener('click', () => showView(tab.dataset.view)));

  /* ---------- 檔案 ---------- */
  function addFiles(list) {
    const incoming = Array.from(list).filter(f => f.size > 0 || /\./.test(f.name));
    if (!incoming.length) return;
    files = files.concat(incoming);
    renderFiles();
    renderToolChoices();
    toast(files.length + ' ' + t('selectedFiles'));
  }
  function renderFiles() {
    $('#filePanel').hidden = !files.length;
    $('#toolPanel').hidden = !files.length;
    const ul = $('#fileList');
    ul.innerHTML = '';
    files.forEach((f, i) => {
      const li = document.createElement('li');
      li.className = 'file-item';
      li.innerHTML = '<div class="file-meta"><strong>' + esc(f.webkitRelativePath || f.name) +
        '</strong><div class="file-size">' + P.fmtBytes(f.size) + '</div></div>';
      const rm = document.createElement('button');
      rm.className = 'btn btn-small';
      rm.textContent = t('remove');
      rm.addEventListener('click', () => {
        files.splice(i, 1);
        renderFiles(); renderToolChoices();
      });
      li.appendChild(rm);
      ul.appendChild(li);
    });
    maybePreviewTable();
  }
  async function maybePreviewTable() {
    const wrap = $('#tablePreviewWrap');
    wrap.hidden = true;
    if (!files.length) return;
    const ext = P.extOf(files[0].name);
    if (!['csv', 'tsv', 'xlsx', 'xls', 'ods', 'json'].includes(ext)) return;
    try {
      const rows = await window.CB.previewTable(files[0]);
      const table = $('#tablePreview');
      table.innerHTML = rows.map((r, i) =>
        '<tr>' + r.map(c => '<' + (i === 0 ? 'th' : 'td') + '>' + esc(c) + '</' + (i === 0 ? 'th' : 'td') + '>').join('') + '</tr>').join('');
      wrap.hidden = false;
    } catch (e) { /* 預覽失敗唔阻轉換 */ }
  }
  $('#pickFilesBtn').addEventListener('click', e => { e.stopPropagation(); $('#fileInput').click(); });
  $('#pickFolderBtn').addEventListener('click', e => { e.stopPropagation(); $('#folderInput').click(); });
  $('#fileInput').addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; });
  $('#folderInput').addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; });
  $('#clearFilesBtn').addEventListener('click', () => {
    files = []; selectedTool = null;
    renderFiles(); renderToolChoices();
  });
  const dz = $('#dropzone');
  dz.addEventListener('click', e => {
    if (e.target.closest('button')) return;
    $('#fileInput').click();
  });
  ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => {
    e.preventDefault(); dz.classList.add('dragover');
  }));
  ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => {
    e.preventDefault(); dz.classList.remove('dragover');
  }));
  dz.addEventListener('drop', async e => {
    const items = e.dataTransfer.items;
    const collected = [];
    async function walk(entry) {
      if (!entry) return;
      if (entry.isFile) {
        await new Promise(res => entry.file(f => { collected.push(f); res(); }, res));
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        while (true) {
          const entries = await new Promise(res => reader.readEntries(res, () => res([])));
          if (!entries.length) break;
          for (const child of entries) await walk(child);
        }
      }
    }
    if (items && items.length && items[0].webkitGetAsEntry) {
      for (const item of items) await walk(item.webkitGetAsEntry());
      addFiles(collected);
    } else {
      addFiles(e.dataTransfer.files);
    }
  });
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', e => e.preventDefault());

  /* ---------- 工具選擇 ---------- */
  const RECOMMEND_PRIORITY = {
    pdf: ['pdf-word', 'pdf-jpg', 'pdf-compress', 'pdf-merge', 'pdf-split', 'pdf-txt'],
    docx: ['word-pdf', 'word-md', 'word-jpg'],
    xlsx: ['excel-csv', 'excel-pdf', 'excel-json'],
    pptx: ['ppt-pdf', 'ppt-jpg', 'ppt-txt'],
    csv: ['csv-xlsx', 'csv-json', 'data-clean'],
    json: ['json-xlsx', 'json-csv', 'json-yaml'],
    md: ['md-pdf', 'md-word', 'md-html'],
    srt: ['srt-vtt', 'srt-ass', 'sub-offset'],
    zip: ['zip-extract'],
    heic: ['heic-jpg', 'img-pdf'],
    mp4: ['video-mp3', 'video-gif', 'video-thumb', 'video-mp4'],
    mp3: ['audio-wav', 'audio-m4a']
  };
  function matchingTools() {
    if (!files.length) return [];
    const sets = files.map(f => new Set(window.CB.toolsForFile(f).map(x => x.id)));
    // 多檔：顯示任何一個檔案適用嘅工具（multi 工具優先）
    const ids = new Set();
    sets.forEach(s => s.forEach(id => ids.add(id)));
    return window.CB.TOOLS.filter(x => ids.has(x.id));
  }
  function renderToolChoices() {
    const rec = $('#recommendTools');
    const all = $('#allTools');
    rec.innerHTML = ''; all.innerHTML = '';
    if (!files.length) return;
    const tools = matchingTools();
    const ext = P.extOf(files[0].name);
    const priority = RECOMMEND_PRIORITY[ext] || [];
    const recommended = [];
    priority.forEach(id => {
      const tool = tools.find(x => x.id === id);
      if (tool) recommended.push(tool);
    });
    tools.forEach(tool => {
      if (recommended.length < 6 && !recommended.includes(tool) && tool.engine === 'local') {
        recommended.push(tool);
      }
    });
    recommended.slice(0, 6).forEach(tool => rec.appendChild(toolCard(tool)));
    tools.forEach(tool => all.appendChild(toolCard(tool)));
    if (selectedTool && !tools.some(x => x.id === selectedTool)) selectedTool = null;
    if (!selectedTool && recommended.length) selectedTool = recommended[0].id;
    renderOptions();
    $$('.tool-card').forEach(c => {
      c.classList.toggle('selected', c.dataset.tool === selectedTool);
      c.setAttribute('aria-pressed', c.dataset.tool === selectedTool ? 'true' : 'false');
    });
  }
  function selectTool(id, scroll) {
    selectedTool = id;
    $$('.tool-card').forEach(c => {
      c.classList.toggle('selected', c.dataset.tool === id);
      c.setAttribute('aria-pressed', c.dataset.tool === id ? 'true' : 'false');
    });
    renderOptions();
    if (!files.length) {
      toast(t('noFiles'));
      showView('convert');
      return;
    }
    if (scroll) $('#startBtn').scrollIntoView({ behavior: settings.reduceMotion ? 'auto' : 'smooth', block: 'center' });
  }

  /* ---------- 選項 ---------- */
  function optionFields(tool) {
    const fields = [];
    const adv = settings.mode === 'advanced';
    const add = (key, labelKey, type, def, extra) =>
      fields.push(Object.assign({ key, label: t(labelKey), type, def }, extra || {}));
    if (!tool) return fields;
    if (tool.needsPassword) add('password', 'password', 'password', '', { hint: t('passwordHint') });
    if (tool.cat === 'image' || tool.id === 'img-pdf') {
      add('quality', 'quality', 'number', 90, { min: 10, max: 100 });
      if (adv) {
        add('maxWidth', 'maxWidth', 'number', 0, { min: 0 });
        add('scalePercent', 'scalePercent', 'number', 100, { min: 5, max: 400 });
        add('rotate', 'rotateDeg', 'select', 0, { options: [0, 90, 180, 270] });
        add('cropPercent', 'cropPercent', 'number', 0, { min: 0, max: 40 });
        add('watermark', 'watermark', 'text', '');
      }
      if (tool.id === 'img-edit') {
        add('targetExt', 'targetFormat', 'select', 'jpg', { options: ['jpg', 'png', 'webp', 'avif'] });
      }
    }
    if (['pdf-rotate'].includes(tool.id)) {
      add('rotateDeg', 'rotateDeg', 'select', 90, { options: [90, 180, 270] });
      add('pageRange', 'pageRange', 'text', '');
    }
    if (['pdf-delete', 'pdf-extract', 'pdf-reorder'].includes(tool.id)) {
      add('pageRange', 'pageRange', 'text', tool.id === 'pdf-reorder' ? '' : '1');
    }
    if (tool.id === 'pdf-split') {
      add('splitMode', 'splitMode', 'select', 'each', {
        options: [['each', t('splitEach')], ['range', t('splitRange')]]
      });
      add('pageRange', 'pageRange', 'text', '1-2');
    }
    if (tool.id === 'pdf-compress') {
      add('compressMode', 'compressMode', 'select', 'strong', {
        options: [['strong', t('compressStrong')], ['light', t('compressLight')]]
      });
      if (adv) { add('dpi', 'dpi', 'number', 108, { min: 36, max: 300 }); add('quality', 'quality', 'number', 72, { min: 10, max: 100 }); }
    }
    if (['pdf-jpg', 'pdf-png', 'pdf-webp'].includes(tool.id) && adv) {
      add('dpi', 'dpi', 'number', 144, { min: 36, max: 300 });
      add('quality', 'quality', 'number', 92, { min: 10, max: 100 });
    }
    if (tool.id === 'pdf-watermark') add('watermarkText', 'watermark', 'text', 'ConvertBridge HK');
    if (tool.cat === 'data' || tool.id === 'data-clean') {
      add('dedupe', 'dedupe', 'checkbox', tool.id === 'data-clean');
      add('trim', 'trimSpaces', 'checkbox', true);
      if (adv) add('encoding', 'encoding', 'select', 'auto', {
        options: [['auto', t('encodingAuto')], ['utf-8', 'UTF-8'], ['big5', 'Big5'], ['gb18030', 'GB18030']]
      });
    }
    if (tool.cat === 'subtitle') {
      add('offsetSec', 'offsetSec', 'number', 0, { step: '0.1' });
      if (adv) add('encoding', 'encoding', 'select', 'auto', {
        options: [['auto', t('encodingAuto')], ['utf-8', 'UTF-8'], ['big5', 'Big5'], ['gb18030', 'GB18030']]
      });
    }
    if (tool.cat === 'media') {
      add('trimStart', 'trimStart', 'text', '');
      add('trimDuration', 'trimDuration', 'number', '', { min: 0, step: '0.1' });
      if (adv) {
        add('crf', 'crf', 'number', 23, { min: 12, max: 40 });
        add('maxHeight', 'maxHeight', 'number', 0, { min: 0 });
      }
    }
    if (tool.cat === 'ocr') {
      add('ocrLang', 'ocrLang', 'select', settings.lang === 'zh-Hans' ? 'chi_sim' : 'chi_tra', {
        options: [['chi_tra', t('ocrHant')], ['chi_sim', t('ocrHans')], ['eng', t('ocrEng')]]
      });
    }
    if (tool.id === 'text-encoding' || tool.cat === 'text') {
      if (adv) add('encoding', 'encoding', 'select', 'auto', {
        options: [['auto', t('encodingAuto')], ['utf-8', 'UTF-8'], ['big5', 'Big5'], ['gb18030', 'GB18030']]
      });
    }
    return fields;
  }
  function renderOptions() {
    const panel = $('#optionsPanel');
    const tool = window.CB.TOOLS.find(x => x.id === selectedTool);
    const fields = optionFields(tool);
    if (!tool || !fields.length) { panel.hidden = true; panel.innerHTML = ''; return; }
    panel.hidden = false;
    panel.innerHTML = '<h3 style="grid-column:1/-1;margin:0">' + esc(t('advancedOptions')) +
      ' · ' + esc(toolName(tool)) + '</h3>';
    fields.forEach(f => {
      const label = document.createElement('label');
      if (f.type === 'checkbox') {
        label.className = 'check';
        label.innerHTML = '<input type="checkbox" data-opt="' + f.key + '"' +
          (f.def ? ' checked' : '') + '> <span>' + esc(f.label) + '</span>';
      } else if (f.type === 'select') {
        const opts = f.options.map(o => {
          const val = Array.isArray(o) ? o[0] : o;
          const lab = Array.isArray(o) ? o[1] : o;
          return '<option value="' + esc(val) + '"' + (String(val) === String(f.def) ? ' selected' : '') +
            '>' + esc(lab) + '</option>';
        }).join('');
        label.innerHTML = '<span>' + esc(f.label) + '</span><select data-opt="' + f.key + '">' + opts + '</select>';
      } else {
        label.innerHTML = '<span>' + esc(f.label) + '</span><input type="' + f.type +
          '" data-opt="' + f.key + '" value="' + esc(f.def) + '"' +
          (f.min !== undefined ? ' min="' + f.min + '"' : '') +
          (f.max !== undefined ? ' max="' + f.max + '"' : '') +
          (f.step ? ' step="' + f.step + '"' : '') + '>' +
          (f.hint ? '<span class="hint">' + esc(f.hint) + '</span>' : '');
      }
      panel.appendChild(label);
    });
  }
  function collectOptions() {
    const opts = {};
    $$('#optionsPanel [data-opt]').forEach(el => {
      const key = el.dataset.opt;
      if (el.type === 'checkbox') opts[key] = el.checked;
      else if (el.type === 'number') opts[key] = el.value === '' ? '' : +el.value;
      else opts[key] = el.value;
    });
    if (opts.rotate !== undefined) opts.rotate = +opts.rotate;
    if (pendingRecipeOpts) Object.assign(opts, pendingRecipeOpts);
    if (opts.trimStart && /^\d+:\d{1,2}$/.test(opts.trimStart)) {
      const [m, s] = opts.trimStart.split(':').map(Number);
      opts.trimStart = String(m * 60 + s);
    }
    return opts;
  }

  /* ---------- 配方 ---------- */
  const RECIPES = [
    { key: 'recipeHomework', tool: 'img-pdf', opts: {} },
    { key: 'recipeWhatsapp', tool: 'img-edit', opts: { targetExt: 'jpg', quality: 72, maxWidth: 1600 } },
    { key: 'recipeSubtitle', tool: 'srt-vtt', opts: {} },
    { key: 'recipeScan', tool: 'ocr-word', opts: {} },
    { key: 'recipeZip', tool: 'zip-create', opts: {} }
  ];
  let pendingRecipeOpts = null;
  function renderRecipes() {
    const row = $('#recipeRow');
    row.innerHTML = '';
    RECIPES.forEach(r => {
      const btn = document.createElement('button');
      btn.className = 'btn recipe-btn';
      btn.textContent = t(r.key);
      btn.addEventListener('click', () => {
        selectedTool = r.tool;
        pendingRecipeOpts = Object.assign({}, r.opts);
        renderToolChoices();
        selectTool(r.tool, false);
        Object.entries(r.opts).forEach(([k, v]) => {
          const el = document.querySelector('[data-opt="' + k + '"]');
          if (el) el.value = v;
        });
        if (!files.length) { toast(t('noFiles')); $('#fileInput').click(); }
      });
      row.appendChild(btn);
    });
  }

  /* ---------- 工具目錄 ---------- */
  function renderCatalog(query) {
    const wrap = $('#toolCatalog');
    wrap.innerHTML = '';
    const q = (query || '').trim().toLowerCase();
    const cats = ['pdf', 'office', 'image', 'data', 'media', 'subtitle', 'archive', 'text', 'ocr'];
    cats.forEach(cat => {
      const tools = window.CB.TOOLS.filter(x => x.cat === cat &&
        (!q || toolName(x).toLowerCase().includes(q) || x.id.includes(q) ||
          x.from.join(' ').includes(q) || String(x.to).includes(q)));
      if (!tools.length) return;
      const h = document.createElement('h3');
      h.className = 'cat-title';
      h.textContent = t('cat_' + cat) + '（' + tools.length + '）';
      wrap.appendChild(h);
      const grid = document.createElement('div');
      grid.className = 'tool-grid';
      tools.forEach(tool => grid.appendChild(toolCard(tool)));
      wrap.appendChild(grid);
    });
  }
  $('#toolSearch').addEventListener('input', e => renderCatalog(e.target.value));

  /* ---------- 佇列 ---------- */
  $('#startBtn').addEventListener('click', () => {
    if (!files.length) { toast(t('noFiles')); return; }
    if (!selectedTool) { toast(t('noTool')); return; }
    const tool = window.CB.TOOLS.find(x => x.id === selectedTool);
    const job = {
      id: ++jobSeq, toolId: selectedTool, toolName: toolName(tool),
      files: files.slice(), opts: collectOptions(),
      status: 'waiting', progress: 0, results: [], error: ''
    };
    pendingRecipeOpts = null;
    const pwEl = document.querySelector('[data-opt="password"]');
    if (pwEl) pwEl.value = '';
    jobs.unshift(job);
    renderJobs();
    showView('queue');
    runQueue();
  });
  async function runQueue() {
    if (queueRunning) return;
    queueRunning = true;
    while (true) {
      if (queuePaused) break;
      const job = jobs.slice().reverse().find(j => j.status === 'waiting');
      if (!job) break;
      job.status = 'running'; job.progress = 0; job.error = '';
      renderJobs();
      announceQueue(job);
      try {
        const results = await window.CB.convert(job.toolId, job.files, job.opts, p => {
          job.progress = Math.round(p * 100);
          updateJobProgress(job);
        });
        if (job.cancelled) { job.results = []; job.status = 'cancelled'; }
        else { job.results = results; job.status = 'done'; job.progress = 100; }
      } catch (e) {
        job.status = job.cancelled ? 'cancelled' : 'error';
        job.error = job.cancelled ? '' : (e && e.message ? e.message : String(e));
      }
      if (job.opts) delete job.opts.password;
      renderJobs();
      announceQueue(job);
    }
    queueRunning = false;
  }
  function announceQueue(job) {
    const el = $('#queueLive');
    if (el) el.textContent = job.toolName + '：' + t('status' +
      job.status.charAt(0).toUpperCase() + job.status.slice(1));
  }
  function updateJobProgress(job) {
    const li = document.querySelector('[data-job="' + job.id + '"]');
    if (!li) return;
    const bar = li.querySelector('.progress');
    if (bar) {
      bar.setAttribute('aria-valuenow', job.progress);
      const fill = bar.querySelector('div');
      if (fill) fill.style.width = job.progress + '%';
    }
    const st = li.querySelector('.status');
    if (st) st.textContent = t('statusRunning') + ' ' + job.progress + '%';
  }
  function downloadBlob(result) {
    const url = URL.createObjectURL(result.blob);
    const a = document.createElement('a');
    a.href = url; a.download = result.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  function renderJobs() {
    const ul = $('#jobList');
    ul.innerHTML = '';
    $('#queueEmpty').hidden = jobs.length > 0;
    const active = jobs.filter(j => j.status === 'waiting' || j.status === 'running').length;
    const badge = $('#queueBadge');
    badge.hidden = !active;
    badge.textContent = active;
    const allResults = jobs.flatMap(j => j.results);
    $('#downloadAllBtn').hidden = allResults.length < 2;
    jobs.forEach(job => {
      const li = document.createElement('li');
      li.className = 'job-item';
      li.dataset.job = job.id;
      const statusLabel = {
        waiting: t('statusWaiting'), running: t('statusRunning') + ' ' + job.progress + '%',
        done: t('statusDone'), error: t('statusError'), cancelled: t('statusCancelled')
      }[job.status] || job.status;
      let html = '<div class="file-meta"><strong>' + esc(job.toolName) + '</strong>' +
        '<div class="file-size">' + job.files.map(f => esc(f.name)).join('、') + '</div>' +
        '<div class="status ' + job.status + '">' + esc(statusLabel) + '</div>' +
        (job.error ? '<div class="status error">' + esc(job.error) + '</div>' : '') + '</div>';
      if (job.status === 'running') {
        html += '<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' +
          job.progress + '" aria-label="' + esc(job.toolName) + '"><div style="width:' + job.progress + '%"></div></div>';
      }
      li.innerHTML = html;
      const actions = document.createElement('div');
      actions.className = 'job-actions';
      if (job.status === 'error') {
        const retry = document.createElement('button');
        retry.className = 'btn btn-small';
        retry.textContent = t('retry');
        retry.addEventListener('click', () => { job.status = 'waiting'; renderJobs(); runQueue(); });
        actions.appendChild(retry);
      }
      if (job.status === 'waiting' || job.status === 'running') {
        const pauseBtn = document.createElement('button');
        pauseBtn.className = 'btn btn-small';
        pauseBtn.textContent = queuePaused ? t('resume') : t('pause');
        pauseBtn.addEventListener('click', () => {
          queuePaused = !queuePaused;
          renderJobs();
          if (!queuePaused) runQueue();
        });
        actions.appendChild(pauseBtn);
      }
      const cancel = document.createElement('button');
      cancel.className = 'btn btn-small';
      cancel.textContent = t('cancel');
      cancel.addEventListener('click', () => {
        if (job.status === 'running') {
          job.cancelled = true;
          toast(t('pauseNote'));
          renderJobs();
        } else {
          jobs = jobs.filter(j => j.id !== job.id);
          renderJobs();
        }
      });
      actions.appendChild(cancel);
      li.appendChild(actions);
      if (job.results.length) {
        const rl = document.createElement('div');
        rl.className = 'result-list';
        job.results.forEach(r => {
          const item = document.createElement('div');
          item.className = 'result-item';
          item.innerHTML = '<div class="file-meta"><strong>' + esc(r.name) + '</strong>' +
            '<div class="file-size">' + P.fmtBytes(r.blob.size) +
            (r.note ? ' · ' + esc(r.note) : '') + '</div></div>';
          const dl = document.createElement('button');
          dl.className = 'btn btn-small btn-primary';
          dl.textContent = t('download');
          dl.addEventListener('click', () => downloadBlob(r));
          item.appendChild(dl);
          rl.appendChild(item);
        });
        if (job.results.length > 1) {
          const zipBtn = document.createElement('button');
          zipBtn.className = 'btn btn-small';
          zipBtn.textContent = t('downloadZip');
          zipBtn.addEventListener('click', async () => {
            downloadBlob(await window.CB.zipResults(job.results));
          });
          rl.appendChild(zipBtn);
        }
        li.appendChild(rl);
      }
      ul.appendChild(li);
    });
  }
  $('#downloadAllBtn').addEventListener('click', async () => {
    const all = jobs.flatMap(j => j.results);
    if (all.length) downloadBlob(await window.CB.zipResults(all));
  });

  /* ---------- 設定事件 ---------- */
  $('#langSelect').addEventListener('change', e => {
    settings.lang = e.target.value; saveSettings(); applyI18n();
  });
  $('#modeSelect').addEventListener('change', e => {
    settings.mode = e.target.value; saveSettings(); applyI18n();
  });
  $('#fontSelect').addEventListener('change', e => {
    settings.font = e.target.value; saveSettings(); applyI18n();
  });
  $('#contrastToggle').addEventListener('change', e => {
    settings.contrast = e.target.checked; saveSettings(); applyI18n();
  });
  $('#motionToggle').addEventListener('change', e => {
    settings.reduceMotion = e.target.checked; saveSettings(); applyI18n();
  });
  $('#readAloudBtn').addEventListener('click', () => {
    if (!('speechSynthesis' in window)) { toast('—'); return; }
    speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(
      t('appName') + '。' + t('tagline') + ' ' + t('privacyBadge') + '。' + t('checkOutput'));
    utter.lang = settings.lang === 'en' ? 'en-US' : settings.lang === 'zh-Hans' ? 'zh-CN' : 'zh-HK';
    speechSynthesis.speak(utter);
  });

  /* ---------- AI 設定 ---------- */
  const AI_PRESETS = [
    { name: 'Ollama（本地）', endpoint: 'http://localhost:11434/v1', model: '' },
    { name: 'LM Studio（本地）', endpoint: 'http://localhost:1234/v1', model: '' },
    { name: 'OpenRouter（免費額度）', endpoint: 'https://openrouter.ai/api/v1', model: '' },
    { name: 'Groq（免費額度）', endpoint: 'https://api.groq.com/openai/v1', model: '' },
    { name: '自訂', endpoint: '', model: '' }
  ];
  function renderAiSlots() {
    const wrap = $('#aiSlots');
    wrap.innerHTML = '';
    aiSlots.forEach((slot, i) => {
      const div = document.createElement('div');
      div.className = 'ai-slot';
      div.innerHTML =
        '<label><span>' + esc(t('aiName')) + ' ' + (i + 1) + '</span>' +
        '<input type="text" data-ai="name" value="' + esc(slot.name) + '" placeholder="' +
        esc(AI_PRESETS[i] ? AI_PRESETS[i].name : '') + '"></label>' +
        '<label><span>' + esc(t('aiEndpoint')) + '</span>' +
        '<input type="text" data-ai="endpoint" value="' + esc(slot.endpoint) + '" placeholder="' +
        esc(AI_PRESETS[i] ? AI_PRESETS[i].endpoint : 'https://…/v1') + '"></label>' +
        '<label><span>' + esc(t('aiModel')) + '</span>' +
        '<input type="text" data-ai="model" value="' + esc(slot.model) + '"></label>' +
        '<label><span>' + esc(t('aiKey')) + '</span>' +
        '<input type="password" data-ai="key" value="' + esc(slot.key) + '" autocomplete="off"></label>';
      const actions = document.createElement('div');
      actions.className = 'row-btns';
      const testBtn = document.createElement('button');
      testBtn.className = 'btn btn-small';
      testBtn.textContent = t('aiTest');
      const status = document.createElement('span');
      status.className = 'hint';
      testBtn.addEventListener('click', async () => {
        readAiSlot(div, i);
        status.textContent = t('aiTesting');
        try {
          const endpoint = (aiSlots[i].endpoint || '').replace(/\/$/, '');
          if (!endpoint) throw new Error('no endpoint');
          const headers = {};
          if (aiSlots[i].key) headers.Authorization = 'Bearer ' + aiSlots[i].key;
          const resp = await fetch(endpoint + '/models', { headers });
          if (!resp.ok) throw new Error('HTTP ' + resp.status);
          status.textContent = t('aiOk');
        } catch (e) {
          status.textContent = t('aiFail') + '：' + e.message;
        }
      });
      const saveBtn = document.createElement('button');
      saveBtn.className = 'btn btn-small btn-primary';
      saveBtn.textContent = t('aiSave');
      saveBtn.addEventListener('click', () => {
        readAiSlot(div, i);
        localStorage.setItem('cb-ai-slots', JSON.stringify(aiSlots));
        toast(t('aiSave') + ' ✓');
      });
      actions.appendChild(testBtn);
      actions.appendChild(saveBtn);
      actions.appendChild(status);
      div.appendChild(actions);
      wrap.appendChild(div);
    });
    const sel = $('#aiUseSlot');
    if (sel) {
      const prev = sel.value;
      sel.innerHTML = aiSlots.map((slot, i) =>
        '<option value="' + i + '">' + esc(slot.name || (t('aiName') + ' ' + (i + 1))) +
        (slot.endpoint ? ' · ' + esc(slot.endpoint) : '') + '</option>').join('');
      if (prev) sel.value = prev;
    }
  }
  function readAiSlot(div, i) {
    div.querySelectorAll('[data-ai]').forEach(el => { aiSlots[i][el.dataset.ai] = el.value.trim(); });
  }

  $('#aiUseRunBtn').addEventListener('click', async () => {
    const status = $('#aiUseStatus');
    const input = $('#aiUseInput').value.trim();
    const idx = +($('#aiUseSlot').value || 0);
    // 先讀返畫面上嘅 slot 值，唔好用舊儲存值
    const slotEls = $$('#aiSlots .ai-slot');
    if (slotEls[idx]) readAiSlot(slotEls[idx], idx);
    const slot = aiSlots[idx] || {};
    const endpoint = (slot.endpoint || '').replace(/\/$/, '');
    if (!endpoint || !slot.model) { status.textContent = t('aiNoSlot'); return; }
    if (!input) { status.textContent = t('aiInput'); return; }
    const confirmMsg = t('aiConfirmSend')
      .replace('{chars}', input.length).replace('{endpoint}', endpoint);
    if (!window.confirm(confirmMsg)) return;
    const action = $('#aiUseAction').value;
    const instruction = action === 'translate-en'
      ? 'Translate the following text into clear English. Output only the translation.'
      : action === 'translate-hant'
        ? '將以下文字翻譯做繁體中文（香港用字）。只輸出譯文。'
        : '整理以下文字：分段、加合適標題、修正明顯錯字，保留原意同所有事實，唔好加新資料。用繁體中文（香港用字）輸出。';
    status.textContent = t('aiTesting');
    $('#aiUseRunBtn').disabled = true;
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (slot.key) headers.Authorization = 'Bearer ' + slot.key;
      const resp = await fetch(endpoint + '/chat/completions', {
        method: 'POST', headers,
        body: JSON.stringify({
          model: slot.model,
          messages: [
            { role: 'system', content: instruction },
            { role: 'user', content: input }
          ]
        })
      });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      const text = data && data.choices && data.choices[0] &&
        data.choices[0].message && data.choices[0].message.content;
      if (!text) throw new Error('AI 回覆格式唔啱');
      $('#aiUseResult').value = text;
      $('#aiUseResultWrap').hidden = false;
      $('#aiUseCopyBtn').hidden = false;
      status.textContent = t('aiOk');
    } catch (e) {
      status.textContent = t('aiFail') + '：' + e.message;
    } finally {
      $('#aiUseRunBtn').disabled = false;
    }
  });
  $('#aiUseCopyBtn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('#aiUseResult').value);
      toast(t('aiCopy') + ' ✓');
    } catch (e) { $('#aiUseResult').select(); }
  });
  $('#exportSettingsBtn').addEventListener('click', () => {
    const data = {
      app: 'convertbridge-hk', version: VERSION, settings,
      aiSlots: aiSlots.map(s => ({ name: s.name, endpoint: s.endpoint, model: s.model }))
    };
    downloadBlob({ name: 'convertbridge-settings.json',
      blob: new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }) });
  });
  $('#importSettingsInput').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data.settings && typeof data.settings === 'object') {
        const s = data.settings;
        if (['zh-Hant', 'zh-Hans', 'en'].includes(s.lang)) settings.lang = s.lang;
        if (['general', 'advanced'].includes(s.mode)) settings.mode = s.mode;
        if (['std', 'large', 'xl'].includes(s.font)) settings.font = s.font;
        if (typeof s.contrast === 'boolean') settings.contrast = s.contrast;
        if (typeof s.reduceMotion === 'boolean') settings.reduceMotion = s.reduceMotion;
      }
      if (Array.isArray(data.aiSlots)) {
        const endpoints = data.aiSlots.slice(0, 5)
          .map(s => String((s && s.endpoint) || '')).filter(Boolean);
        const changed = endpoints.some((ep, i) => ep !== (aiSlots[i].endpoint || ''));
        if (changed && !window.confirm(
          '匯入設定會更改 AI Endpoint 為：\n' + endpoints.join('\n') +
          '\n之後測試/使用 AI 時，Key 同文字會送去呢啲地址。確定匯入？')) {
          e.target.value = '';
          return;
        }
        data.aiSlots.slice(0, 5).forEach((s, i) => {
          aiSlots[i].name = String((s && s.name) || '').slice(0, 80);
          aiSlots[i].endpoint = String((s && s.endpoint) || '').slice(0, 300);
          aiSlots[i].model = String((s && s.model) || '').slice(0, 120);
        });
        localStorage.setItem('cb-ai-slots', JSON.stringify(aiSlots));
      }
      saveSettings(); applyI18n();
      toast('✓');
    } catch (err) { toast(t('statusError') + '：' + err.message); }
    e.target.value = '';
  });

  /* ---------- PWA ---------- */
  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstall = e;
    $('#installBtn').hidden = false;
  });
  $('#installBtn').addEventListener('click', async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice;
    deferredInstall = null;
    $('#installBtn').hidden = true;
  });
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            const later = +(localStorage.getItem('cb-update-later') || 0);
            if (Date.now() > later) $('#updateBar').hidden = false;
          }
        });
      });
    }).catch(() => { /* 離線殼失敗唔阻使用 */ });
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!refreshing) { refreshing = true; location.reload(); }
    });
  }
  $('#updateNowBtn').addEventListener('click', async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg && reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    else location.reload();
  });
  $('#updateLaterBtn').addEventListener('click', () => {
    localStorage.setItem('cb-update-later', String(Date.now() + 7 * 24 * 3600 * 1000));
    $('#updateBar').hidden = true;
  });

  applyI18n();
  window.CBApp = { showView, addFiles, selectTool, getJobs: () => jobs, VERSION };
})();
