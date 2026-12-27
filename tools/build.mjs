#!/usr/bin/env node
// 補助スクリプト（loilonote-web/scripts/loilo-helpers.js）の短縮版を作り、SKILL.md に埋め込む。
//   npm run build   … loilo-helpers.min.js と、SKILL.md の「入れ方」の欄（確認値と取り込み先）を作り直す
//   npm run check   … 作り直しても差分が出ないことだけを確かめる（Pull Request の前に実行）
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { minify } from 'terser';

const root = fileURLToPath(new URL('..', import.meta.url));
const SRC = root + 'loilonote-web/scripts/loilo-helpers.js';
const MIN = root + 'loilonote-web/scripts/loilo-helpers.min.js';
const DOC = root + 'loilonote-web/SKILL.md';
const check = process.argv.includes('--check');

const src = readFileSync(SRC, 'utf8');
const version = (src.match(/version: '([\d.]+)'/) || [])[1];
if (!version) throw new Error('loilo-helpers.js に version がありません');

const out = await minify(src, {
  compress: { passes: 2 },
  mangle: true,
  format: { comments: false, ascii_only: false, max_line_len: 900 },
});
const code = `/*! LN ${version} | loilonote-web 補助スクリプト（非公式・MIT License） | 生成物: 元は scripts/loilo-helpers.js */\n${out.code.trim()}`;
// 手で貼るときに String.raw`…` で包めるよう、バッククォートと ${ を含めない。
if (/`|\$\{/.test(code) || code.endsWith('\\')) throw new Error('短縮版にバッククォートか ${ が含まれています。元のスクリプトでテンプレート文字列を使わないでください');

// 文字数と FNV-1a（UTF-16 のコード単位ごと）。ブラウザ側で同じ計算をして、写し間違いがないか確かめる。
let h = 2166136261;
for (let i = 0; i < code.length; i++) h = Math.imul(h ^ code.charCodeAt(i), 16777619) >>> 0;
const want = `${code.length} ${h.toString(16)}`;

const load = [
  '```js',
  `(() => { const s = (localStorage.LN_SRC || '').trim(), want = '${want}'; let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; const got = s.length + ' ' + h.toString(16); return got === want ? ((0, eval)(s), 'LN ' + window.LN.version) : '入れ直しが必要: ' + got; })()`,
  '```',
].join('\n');
// 取り込み先は、短縮版の中身そのものを指す（git の blob。ブランチやマージの状態に左右されず、この SKILL.md と必ず同じ版になる）。
const bytes = Buffer.from(code, 'utf8');
const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const get = [
  '1. 別のタブで次の URL を開く（補助スクリプトの短縮版が JSON で表示される）。',
  '   `https://api.github.com/repos/aretarumakan/loilonote-web-TeraSkill/git/blobs/' + blob + '`',
  '2. そのタブで実行する（1 行のまま）。',
  '   ```js',
  "   location.href = 'https://loilonote.app/robots.txt#' + encodeURIComponent(new TextDecoder().decode(Uint8Array.from(atob(JSON.parse(document.body.innerText).content.replace(/\\s/g, '')), c => c.charCodeAt(0)))); 'ok'",
  '   ```',
  '3. 同じタブ（ロイロノートの「見つかりません」のページに変わっている）で実行する。',
  '   ```js',
  "   localStorage.LN_SRC = decodeURIComponent(location.hash.slice(1)); history.replaceState(null, '', location.pathname); localStorage.LN_SRC.length",
  '   ```',
  '4. そのタブを閉じる。',
].join('\n');

let doc = readFileSync(DOC, 'utf8');
const put = (name, text) => {
  const re = new RegExp(`(<!-- ${name}:BEGIN[^>]*-->)[\\s\\S]*?(<!-- ${name}:END -->)`);
  if (!re.test(doc)) throw new Error(`SKILL.md に <!-- ${name}:BEGIN --> 〜 <!-- ${name}:END --> がありません`);
  doc = doc.replace(re, (_, a, b) => a + '\n' + text + '\n' + b);
};
put('LN-LOAD', load);
put('LN-GET', get);
doc = doc.replace(/'LN \d+\.\d+\.\d+'/g, `'LN ${version}'`);

const files = [[MIN, code], [DOC, doc]];
if (check) {
  const stale = files.filter(([path, text]) => { try { return readFileSync(path, 'utf8') !== text; } catch { return true; } });
  if (stale.length) {
    console.error('作り直しが必要です（npm run build を実行してコミットしてください）:\n' + stale.map(([p]) => '  ' + p.replace(root, '')).join('\n'));
    process.exit(1);
  }
  console.log(`OK: LN ${version}（${want}）`);
} else {
  for (const [path, text] of files) writeFileSync(path, text);
  console.log(`LN ${version}: ${want}`);
}
