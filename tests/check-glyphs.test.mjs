// Тесты проверки букв в шрифтах (`tools/check-glyphs.py`, бэклог 91).
//
// check-glyphs стоит в `npm run build` и роняет сборку, если буквы текста
// игры нет в шрифте, которым её рисуют. Без него браузер молча подставит
// букву из запасного шрифта — в пиксельном заголовке встанет чужая гладкая
// буква, и первыми это поймают переводы. Сам скрипт до сих пор не
// проверялся. Здесь он запускается во временной папке: шрифты и
// `core/text.js` (роли шрифтов) — настоящие, а словарь строк, банк карт и
// экраны — выдуманные. Рабочее дерево не трогается.
//
// Буквы для проверок подобраны по настоящим шрифтам: «漢» нет ни в одном,
// «Ж» есть в Kingdom и Pixelify Sans, но не в Alagard, «›» есть только в
// Pixelify Sans.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PY = process.env.PYTHON || 'python3';

const stringsJs = (dicts) => `export const DICTS = ${JSON.stringify(dicts)};\n`;
const cardsJs = (cards) => `export const CARDS = ${JSON.stringify(cards)};\n`;
const CARD = {
  id: 'fool', numeral: '0', name: 'The Fool', arrival: 'Step lightly.',
  intro: 'The road waits.', reading: { work: 'Begin.', love: 'Open.', mental: 'Breathe.' },
};
const OK = {
  'src/data/strings.js': stringsJs({ en: { start: 'BEGIN', lines: ['one', 'two'] }, ru: { start: 'НАЧАТЬ', lines: ['раз', 'два'] } }),
  'src/data/cards.js': cardsJs({ fool: CARD }),
};

// files — { путь от корня: текст }, поверх OK
function check(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'check-glyphs-'));
  try {
    cpSync(join(root, 'tools/check-glyphs.py'), join(dir, 'tools/check-glyphs.py'));
    cpSync(join(root, 'src/core/text.js'), join(dir, 'src/core/text.js'));
    for (const f of ['kingdom.ttf', 'pixelify-sans.ttf', 'alagard.ttf']) {
      cpSync(join(root, 'public/assets', f), join(dir, 'public/assets', f));
    }
    for (const [path, text] of Object.entries({ ...OK, ...files })) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    const r = spawnSync(PY, ['-B', join(dir, 'tools/check-glyphs.py')], { encoding: 'utf8' });
    return { status: r.status, out: r.stdout, err: r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const summary = /^check-glyphs: проверено букв по шрифтам — Kingdom (\d+), Pixelify Sans (\d+), Alagard (\d+); без глифа (\d+)\n$/;
const counts = (out) => out.match(summary).slice(1).map(Number);

test('check-glyphs: все буквы на месте — проходит и печатает итог', () => {
  const r = check();
  assert.equal(r.status, 0, r.out + r.err);
  assert.equal(r.err, '');
  assert.match(r.out, summary);
  const [k, p, a, bad] = counts(r.out);
  assert.ok(k > 0 && p > k && a === 1, `${k} ${p} ${a}`); // numeral «0» — одна буква Alagard
  assert.equal(bad, 0);
});

test('check-glyphs: буквы нет в шрифте — сборка падает, называет место, шрифт и букву', () => {
  const r = check({ 'src/data/strings.js': stringsJs({ en: { start: 'BEGIN' }, ja: { start: '漢' } }) });
  assert.equal(r.status, 1);
  // строки интерфейса проверяются и в Kingdom, и в Pixelify Sans
  assert.match(r.err, /^check-glyphs: strings ja: start: нет в Kingdom — «漢» U\+6F22$/m);
  assert.match(r.err, /^check-glyphs: strings ja: start: нет в Pixelify Sans — «漢» U\+6F22$/m);
  assert.match(r.err, /новые буквы Kingdom — только через tools\/subset-kingdom\.py/);
  assert.equal(counts(r.out)[3], 2);
});

test('check-glyphs: строки-массивы словаря проверяются построчно', () => {
  const r = check({ 'src/data/strings.js': stringsJs({ en: { lines: ['ok', 'x漢'] } }) });
  assert.equal(r.status, 1);
  assert.match(r.err, /strings en: lines: нет в Kingdom — «漢»/);
});

test('check-glyphs: имя карты и arrival — в обоих шрифтах', () => {
  // «›» есть в Pixelify Sans, но не в Kingdom
  const r = check({ 'src/data/cards.js': cardsJs({ fool: { ...CARD, name: 'Fool ›', arrival: '›' } }) });
  assert.equal(r.status, 1);
  assert.match(r.err, /^check-glyphs: cards fool: name: нет в Kingdom — «›» U\+203A$/m);
  assert.match(r.err, /^check-glyphs: cards fool: arrival: нет в Kingdom — «›» U\+203A$/m);
  assert.doesNotMatch(r.err, /Pixelify Sans/);
});

test('check-glyphs: intro и предсказания — только в Pixelify Sans', () => {
  const ok = check({ 'src/data/cards.js': cardsJs({ fool: { ...CARD, intro: 'a › b', reading: { work: '›' } } }) });
  assert.equal(ok.status, 0, ok.err);
  const bad = check({ 'src/data/cards.js': cardsJs({ fool: { ...CARD, reading: { love: 'Love 漢' } } }) });
  assert.equal(bad.status, 1);
  assert.match(bad.err, /^check-glyphs: cards fool: reading\.love: нет в Pixelify Sans — «漢» U\+6F22$/m);
  assert.doesNotMatch(bad.err, /нет в Kingdom/);
});

test('check-glyphs: номер карты — в Alagard', () => {
  const r = check({ 'src/data/cards.js': cardsJs({ fool: { ...CARD, numeral: 'Ж' } }) });
  assert.equal(r.status, 1);
  assert.match(r.err, /^check-glyphs: cards fool: numeral: нет в Alagard — «Ж» U\+0416$/m);
  assert.equal(counts(r.out)[3], 1);
});

test('check-glyphs: пробелы не считаются буквами', () => {
  const r = check({ 'src/data/strings.js': stringsJs({ en: { a: 'A  A\n\tA ' } }) });
  assert.equal(r.status, 0, r.err);
});

test('check-glyphs: текст в fillText на экране — шрифт по роли setFont', () => {
  const screen = (role) => `import { setFont } from '../core/text.js';\nexport function draw(ctx) {\n  setFont(ctx, '${role}');\n  ctx.fillText('›', 0, 0);\n}\n`;
  // body — Pixelify Sans, там «›» есть
  assert.equal(check({ 'src/screens/a.js': screen('body') }).status, 0);
  // title — Kingdom, там «›» нет
  const r = check({ 'src/screens/a.js': screen('title') });
  assert.equal(r.status, 1);
  assert.match(r.err, /^check-glyphs: src\/screens\/a\.js:4: нет в Kingdom — «›» U\+203A$/m);
});

test('check-glyphs: setFontFitted и .font = строка или константа тоже задают шрифт', () => {
  const fitted = check({ 'src/a.js': "setFontFitted(ctx, 'cardNumeral', 10);\nctx.fillText('Ж', 0, 0);\n" });
  assert.equal(fitted.status, 1);
  assert.match(fitted.err, /src\/a\.js:2: нет в Alagard — «Ж»/);
  const str = check({ 'src/a.js': "ctx.font = '20px Alagard, serif';\nctx.fillText('Ж', 0, 0);\n" });
  assert.match(str.err, /src\/a\.js:2: нет в Alagard — «Ж»/);
  const konst = check({ 'src/a.js': "const F = '12px \"Pixelify Sans\"';\nctx.font = F;\nctx.fillText('›', 0, 0);\n" });
  assert.equal(konst.status, 0, konst.err);
});

test('check-glyphs: берётся последний шрифт выше по файлу', () => {
  const r = check({ 'src/a.js': "setFont(ctx, 'body');\nsetFont(ctx, 'title');\nctx.fillText('›', 0, 0);\nsetFont(ctx, 'body');\n" });
  assert.equal(r.status, 1);
  assert.match(r.err, /src\/a\.js:3: нет в Kingdom — «›»/);
});

test('check-glyphs: не-ASCII буква вне fillText тоже проверяется, ASCII — нет', () => {
  // `›${…}` — литерал склеивается и уходит в fillText через переменную
  const r = check({ 'src/a.js': "setFont(ctx, 'title');\nconst label = `›${name}`;\nconst id = '#$%';\n" });
  assert.equal(r.status, 1);
  assert.match(r.err, /src\/a\.js:2: нет в Kingdom — «›»/);
  assert.equal(counts(r.out)[3], 1, 'ASCII вне fillText («#$%» нет в Kingdom) не проверяется');
});

test('check-glyphs: не-ASCII без выставленного шрифта — ошибка «не понять»', () => {
  const r = check({ 'src/a.js': "ctx.fillText('loading…', 0, 0);\n" });
  assert.equal(r.status, 1);
  assert.match(r.err, /^check-glyphs: src\/a\.js:1: не понять, каким шрифтом рисуется «loading…» — выставь шрифт выше в том же файле$/m);
});

test('check-glyphs: комментарии, регэкспы, throw и console пропускаются', () => {
  const r = check({
    'src/a.js': [
      '// заголовок по-русски — «›»',
      '/* многострочный',
      '   комментарий 漢 */',
      "const re = /[«»]/g;",
      "throw new Error('нет карты «x»');",
      "console.warn('сломалось — 漢');",
      '',
    ].join('\n'),
  });
  assert.equal(r.status, 0, r.err);
});

test('check-glyphs: src/data/ и core/text.js вторым проходом не смотрит', () => {
  const r = check({ 'src/data/other.js': "export const X = '漢';\n" });
  assert.equal(r.status, 0, r.err);
});

test('check-glyphs: настоящие тексты проекта проходят', () => {
  const r = spawnSync(PY, ['-B', join(root, 'tools/check-glyphs.py')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, summary);
  assert.equal(counts(r.stdout)[3], 0);
});
