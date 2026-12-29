/* 萬轉通 ConvertBridge HK — 純函式單元測試（Node） */
import { createRequire } from 'node:module';
import assert from 'node:assert';
const require = createRequire(import.meta.url);
const P = require('../pure.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('✓', name); }
  catch (e) { console.error('✗', name, '-', e.message); process.exitCode = 1; }
}
async function testAsync(name, fn) {
  try { await fn(); passed++; console.log('✓', name); }
  catch (e) { console.error('✗', name, '-', e.message); process.exitCode = 1; }
}

test('CSV 解析引號同逗號', () => {
  const rows = P.parseDelimited('姓名,備註\n陳大文,"你好, 世界"\n李小明,"佢話 ""好"""', ',');
  assert.strictEqual(rows.length, 3);
  assert.strictEqual(rows[1][1], '你好, 世界');
  assert.strictEqual(rows[2][1], '佢話 "好"');
});
test('CSV 輸出往返', () => {
  const rows = [['a', 'b,c'], ['1', '2']];
  assert.deepStrictEqual(P.parseDelimited(P.toDelimited(rows, ','), ','), rows);
});
test('表格清理去重', () => {
  const rows = [['名', '分'], [' 阿明 ', '90'], ['阿明', '90'], ['', ''], ['阿珍', '85']];
  const cleaned = P.cleanRows(rows, { dedupe: true, trim: true });
  assert.strictEqual(cleaned.length, 3);
});
test('JSON 物件轉行列', () => {
  const rows = P.objectsToRows([{ a: 1, b: 2 }, { a: 3, c: 4 }]);
  assert.deepStrictEqual(rows[0], ['a', 'b', 'c']);
  assert.deepStrictEqual(rows[2], [3, '', 4]);
});
test('XML 轉 JSON 連屬性', () => {
  const obj = P.xmlToJson('<root><item id="1">蘋果</item><item id="2">橙</item></root>');
  assert.strictEqual(obj.root.item.length, 2);
  assert.strictEqual(obj.root.item[0]['@id'], '1');
  assert.strictEqual(obj.root.item[0]['#text'], '蘋果');
});
test('JSON 轉 XML', () => {
  const xml = P.jsonToXml({ name: '阿明<test>', age: 9 }, 'person');
  assert.ok(xml.includes('<name>阿明&lt;test&gt;</name>'));
});
test('SRT 解析同輸出 VTT', () => {
  const cues = P.parseSubtitles('1\n00:00:01,000 --> 00:00:03,500\n你好世界\n\n2\n00:00:04,000 --> 00:00:05,000\n第二句\n', 'srt');
  assert.strictEqual(cues.length, 2);
  assert.strictEqual(cues[0].end, 3.5);
  const vtt = P.formatSubtitles(cues, 'vtt');
  assert.ok(vtt.startsWith('WEBVTT'));
  assert.ok(vtt.includes('00:00:01.000 --> 00:00:03.500'));
});
test('ASS 同 TTML 往返', () => {
  const cues = [{ start: 1, end: 2.5, text: '你好\n世界' }];
  const ass = P.formatSubtitles(cues, 'ass');
  const back = P.parseSubtitles(ass, 'ass');
  assert.strictEqual(back[0].text, '你好\n世界');
  const ttml = P.formatSubtitles(cues, 'ttml');
  const back2 = P.parseSubtitles(ttml, 'ttml');
  assert.strictEqual(back2[0].start, 1);
});
test('字幕偏移', () => {
  const cues = P.offsetCues([{ start: 1, end: 2, text: 'a' }], 1.5);
  assert.strictEqual(cues[0].start, 2.5);
  const neg = P.offsetCues([{ start: 0.5, end: 1, text: 'a' }], -2);
  assert.strictEqual(neg.length, 0);
});
test('TAR 建立同解析往返', () => {
  const data = new TextEncoder().encode('你好 TAR');
  const tar = P.tarCreate([{ name: 'hello.txt', data }, { name: 'dir/b.bin', data: new Uint8Array([1, 2, 3]) }]);
  const files = P.tarParse(tar);
  assert.strictEqual(files.length, 2);
  assert.strictEqual(new TextDecoder().decode(files[0].data), '你好 TAR');
  assert.strictEqual(files[1].name, 'dir/b.bin');
});
test('不安全路徑攔截', () => {
  assert.strictEqual(P.isSafeArchivePath('../evil.txt'), false);
  assert.strictEqual(P.isSafeArchivePath('/abs.txt'), false);
  assert.strictEqual(P.isSafeArchivePath('ok/file.txt'), true);
});
test('ICO 格式', () => {
  const ico = P.icoFromPng(new Uint8Array([0x89, 0x50, 0x4E, 0x47]), 64, 64);
  assert.strictEqual(ico[2], 1);
  assert.strictEqual(ico[6], 64);
});
test('頁面範圍解析', () => {
  assert.deepStrictEqual(P.parsePageRange('1-3,5', 10), [0, 1, 2, 4]);
  assert.deepStrictEqual(P.parsePageRange('3-1', 10), [2, 1, 0]);
  assert.deepStrictEqual(P.parsePageRange('', 3), [0, 1, 2]);
});
test('Big5 編碼偵測', () => {
  // 「香港」Big5: AD BB B4 E4
  const bytes = new Uint8Array([0xAD, 0xBB, 0xB4, 0xE4, 0x0A]);
  const { text, encoding } = P.decodeText(bytes, 'auto');
  assert.strictEqual(encoding, 'big5');
  assert.ok(text.includes('香港'));
});
test('檔名清理', () => {
  assert.strictEqual(P.sanitizeName('a/b:c*.txt'), 'a_b_c_.txt');
});
await testAsync('SHA-256', async () => {
  const hex = await P.sha256Hex(new TextEncoder().encode('abc'));
  assert.strictEqual(hex, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

console.log('\n' + passed + ' 項通過');
if (process.exitCode) process.exit(1);

// QC 修復回歸測試
assert.strictEqual(P.toDelimited([['=2+2', '-5', '@SUM(A1)', '正常']], ',').includes("'=2+2"), true);
assert.strictEqual(P.toDelimited([['=2+2', '-5']], ',').includes(',-5'), true);
assert.throws(() => P.parsePageRange('abc', 3), /頁面範圍無效/);
assert.strictEqual(P.sanitizePath('資料夾/../功課.pdf'), '資料夾/功課.pdf');
assert.strictEqual(P.sanitizeName('a'.repeat(200) + '.pdf').endsWith('.pdf'), true);
assert.strictEqual(P.jsonToXml({ '1 bad key': 'x' }, 'root').includes('<_1_bad_key>'), true);
console.log('QC 回歸測試通過');
